(async () => {
  const config = window.cromLinkSession;
  try {
    const session = await fetch(config.ouvrir, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json', 'X-CROM-WordPress': 'ouvrir' },
    });
    if (session.status !== 204) return;

    const verification = await fetch(config.etat, { credentials: 'same-origin', cache: 'no-store' });
    if (!verification.ok || !(await verification.json()).connecte) return;

    if (location.pathname.endsWith('/wp-login.php')) {
      const redirection = new URL(location.href).searchParams.get('redirect_to');
      const cible = new URL(redirection || config.admin, location.origin);
      location.replace(cible.origin === location.origin ? cible.href : config.admin);
    } else {
      location.reload();
    }
  } catch {
    // Le site public reste accessible si CROM est momentanément indisponible.
  }
})();
