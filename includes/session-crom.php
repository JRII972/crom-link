<?php

defined('ABSPATH') || exit;

final class Crom_Link_Session_Crom
{
    private const COOKIE = 'crom_wordpress';

    private const META = '_crom_link_identite';

    private static int $nouvelle_session = 0;

    private static bool $resolution = false;

    public static function initialiser(): void
    {
        add_filter('determine_current_user', [self::class, 'utilisateur'], 30);
        add_action('init', [self::class, 'cookies_wordpress'], 0);
        add_action('wp_enqueue_scripts', [self::class, 'script']);
        add_action('login_enqueue_scripts', [self::class, 'script']);
        add_action('wp_ajax_crom_link_session', [self::class, 'etat']);
        add_action('wp_ajax_nopriv_crom_link_session', [self::class, 'etat']);
        add_filter('wp_authenticate_user', [self::class, 'connexion_locale']);
        add_filter('allow_password_reset', [self::class, 'mot_de_passe_local'], 10, 2);
        add_filter('wp_is_application_passwords_available_for_user', static fn (bool $autorise, WP_User $utilisateur): bool =>
            $autorise && get_user_meta($utilisateur->ID, self::META, true) === '', 10, 2);
    }

    public static function utilisateur(int|false|null $id): int|false|null
    {
        if (self::$resolution) {
            return $id;
        }
        self::$resolution = true;
        try {
            return self::synchroniser($id);
        } finally {
            self::$resolution = false;
        }
    }

    private static function synchroniser(int|false|null $id): int|false|null
    {
        $compte_local = $id && get_user_meta($id, self::META, true) === '';
        if ($compte_local) {
            return $id;
        }

        $preuve = $_COOKIE[self::COOKIE] ?? '';
        $destination = self::destination();
        $profil = $destination && is_string($preuve) && $preuve !== '' && strlen($preuve) <= 2048
            ? self::profil($destination, $preuve)
            : null;

        if ($profil !== null) {
            $utilisateur = self::associer($profil);
            if ($utilisateur) {
                if ($id !== $utilisateur->ID) {
                    self::effacer_session($id);
                    self::$nouvelle_session = $utilisateur->ID;
                }

                return $utilisateur->ID;
            }
        }

        if ($id) {
            self::effacer_session($id);
        }

        return false;
    }

    private static function destination(): ?string
    {
        $url = crom_link_base_url();
        $crom = wp_parse_url($url);
        $site = wp_parse_url(home_url());
        if (($crom['scheme'] ?? '') !== ($site['scheme'] ?? '')
            || ($crom['host'] ?? '') !== ($site['host'] ?? '')
            || ($crom['port'] ?? null) !== ($site['port'] ?? null)
            || ! in_array($crom['scheme'] ?? '', ['https', 'http'], true)
            || isset($crom['user']) || isset($crom['pass']) || isset($crom['query']) || isset($crom['fragment'])) {
            return null;
        }

        return $url.'/wordpress/session';
    }

    private static function profil(string $destination, string $preuve): ?array
    {
        $response = wp_remote_get($destination.'/profil', [
            'timeout' => 2,
            'redirection' => 0,
            'limit_response_size' => 4096,
            'headers' => [
                'Accept' => 'application/json',
                'X-CROM-WordPress' => 'profil',
                'Cookie' => self::COOKIE.'='.rawurlencode($preuve),
            ],
        ]);
        if (is_wp_error($response) || wp_remote_retrieve_response_code($response) !== 200) {
            return null;
        }

        $profil = json_decode(wp_remote_retrieve_body($response), true);
        if (! is_array($profil) || ! is_string($profil['id'] ?? null) || ! preg_match('/^[A-Za-z0-9_-]{1,80}$/D', $profil['id'])
            || ! is_string($profil['pseudo'] ?? null)
            || ! in_array($profil['role'] ?? null, ['subscriber', 'contributor', 'editor', 'administrator'], true)) {
            return null;
        }

        return $profil;
    }

    private static function associer(array $profil): ?WP_User
    {
        $login = 'crom-'.substr(hash('sha256', $profil['id']), 0, 40);
        $pseudo = sanitize_text_field($profil['pseudo']) ?: 'Membre';
        $compte = get_user_by('login', $login) ?: self::creer_compte($profil, $login, $pseudo);
        if (! $compte || get_user_meta($compte->ID, self::META, true) !== $profil['id']) {
            return null;
        }

        if ($compte->caps !== [$profil['role'] => true]) {
            $compte->remove_all_caps();
            $compte->set_role($profil['role']);
        }
        if ($compte->display_name !== $pseudo) {
            wp_update_user(wp_slash(['ID' => $compte->ID, 'display_name' => $pseudo]));
        }

        return $compte;
    }

    private static function creer_compte(array $profil, string $login, string $pseudo): ?WP_User
    {
        global $wpdb;
        // Le verrou évite que deux premières requêtes créent le même compte miroir.
        $verrou = 'crom-wp:'.substr(hash('sha256', $wpdb->users.'|'.$login), 0, 48);
        if ((int) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, 2)', $verrou)) !== 1) {
            return null;
        }
        try {
            $existant = get_user_by('login', $login);
            if ($existant) {
                return $existant;
            }
            $id = wp_insert_user(wp_slash([
                'user_login' => $login,
                'user_pass' => wp_generate_password(48, true, true),
                'display_name' => $pseudo,
                'nickname' => $pseudo,
                'role' => $profil['role'],
                'meta_input' => [self::META => $profil['id']],
            ]));

            return is_wp_error($id) ? null : (get_user_by('id', $id) ?: null);
        } finally {
            $wpdb->get_var($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $verrou));
        }
    }

    private static function effacer_session(int|false|null $id): void
    {
        if (! $id) {
            return;
        }

        $session = wp_parse_auth_cookie('', 'logged_in');
        if ($session) {
            WP_Session_Tokens::get_instance($id)->destroy($session['token']);
        }
        wp_clear_auth_cookie();
        unset($_COOKIE[AUTH_COOKIE], $_COOKIE[SECURE_AUTH_COOKIE], $_COOKIE[LOGGED_IN_COOKIE]);
    }

    public static function cookies_wordpress(): void
    {
        if (! self::$nouvelle_session) {
            return;
        }

        $copier = static function (string $cookie, int $expire, int $expiration, int $id, string $scheme): void {
            // wp-admin et les nonces peuvent relire les cookies dans cette même requête.
            $nom = match ($scheme) {
                'secure_auth' => SECURE_AUTH_COOKIE,
                'logged_in' => LOGGED_IN_COOKIE,
                default => AUTH_COOKIE,
            };
            $_COOKIE[$nom] = $cookie;
        };
        add_action('set_auth_cookie', $copier, 10, 5);
        add_action('set_logged_in_cookie', $copier, 10, 5);
        wp_set_auth_cookie(self::$nouvelle_session, false, is_ssl());
        remove_action('set_auth_cookie', $copier, 10);
        remove_action('set_logged_in_cookie', $copier, 10);
    }

    public static function script(): void
    {
        $destination = self::destination();
        if (! $destination || is_user_logged_in() || isset($_GET['loggedout'])) {
            return;
        }
        $assets = dirname(__DIR__).'/assets/';
        wp_enqueue_script('crom-link-session', plugins_url('assets/session-crom.js', CROM_LINK_FILE), [], (string) filemtime($assets.'session-crom.js'), true);
        wp_add_inline_script('crom-link-session', 'window.cromLinkSession = '.wp_json_encode([
            'ouvrir' => $destination.'/ouvrir',
            'etat' => admin_url('admin-ajax.php?action=crom_link_session'),
            'admin' => admin_url(),
        ]).';', 'before');
    }

    public static function etat(): void
    {
        nocache_headers();
        wp_send_json(['connecte' => is_user_logged_in()]);
    }

    public static function connexion_locale(WP_User|WP_Error $user): WP_User|WP_Error
    {
        if ($user instanceof WP_User && get_user_meta($user->ID, self::META, true) !== '') {
            return new WP_Error('crom_link_auth', 'Connectez-vous depuis CROM avec ce compte.');
        }

        return $user;
    }

    public static function mot_de_passe_local(bool|WP_Error $autorise, int $id): bool|WP_Error
    {
        return is_wp_error($autorise) ? $autorise : $autorise && get_user_meta($id, self::META, true) === '';
    }
}

Crom_Link_Session_Crom::initialiser();
