# crom-link
Plugin Wordpress pour faire le lien avec le calendrier 

## Construire une release

Après avoir commité les changements et incrémenté la version :

```sh
python3 scripts/build-release.py /chemin/crom-link-x.y.z.zip
```

La construction utilise HEAD, télécharge les dépendances officielles du module de mise à jour à une révision figée, vérifie leurs empreintes et teste le ZIP extrait. Elle nécessite Python 3, PHP, Node.js et un accès HTTPS à GitHub. Publier ce ZIP comme pièce jointe de la release ; une archive `git archive` seule ne contient pas les dépendances. Les dépendances générées restent hors Git.

Créer une release GitHub avec le tag correspondant à la version de `crom-link.php` (`v1.8.3`, par exemple) et joindre le ZIP versionné.

## Dépôt privé (facultatif)

Si le dépôt devient privé, créez un jeton GitHub fine-grained limité au dépôt, avec la permission **Contents: Read-only**. Renseignez `LBDR_GITHUB_TOKEN` dans l’environnement PHP du serveur ou comme constante de `wp-config.php`. Le module de mise à jour utilise ce jeton pour lire les releases et télécharger leurs pièces jointes.
