(function () {
    'use strict';
    document.querySelectorAll('[data-crom-details]').forEach(function (button) {
        if (button.closest('[inert], .crom-editor-preview') || button.dataset.cromReady) return;
        button.dataset.cromReady = 'true';
        button.addEventListener('click', function () {
            const dialog = document.getElementById(button.dataset.cromDetails);
            if (dialog && !dialog.open) dialog.showModal();
        });
    });
    document.querySelectorAll('[data-crom-sessions-carousel]').forEach(function (carousel) {
        // L’accueil du thème possède déjà son propre carrousel.
        if (carousel.closest('[inert], .crom-editor-preview, .lbdr-carrousel-parties') || carousel.dataset.cromReady) return;
        carousel.dataset.cromReady = 'true';
        const track = carousel.querySelector('.crom-cards-grid');
        const cards = [...(track?.querySelectorAll(':scope > .card') ?? [])];
        if (cards.length < 2) return;
        const previous = document.createElement('button');
        const next = document.createElement('button');
        for (const [button, label, glyph, side] of [[previous, 'Partie précédente', '‹', 'prev'], [next, 'Partie suivante', '›', 'next']]) {
            button.type = 'button';
            button.className = 'crom-parties-fleche crom-parties-' + side;
            button.setAttribute('aria-label', label);
            button.innerHTML = '<span aria-hidden="true">' + glyph + '</span>';
            carousel.append(button);
        }
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

      let visible = false;
      let timer;
      let activeCard;
      let commanded = false;

      // Les copies gardent les cartes voisines visibles au raccord de la boucle.
      const buffer = 3;
      const wrap = index => ((index % cards.length) + cards.length) % cards.length;
      const copyCard = index => {
        const copy = cards[wrap(index)].cloneNode(true);
        copy.tabIndex = -1;
        copy.setAttribute('aria-hidden', 'true');
        return copy;
      };
      const before = Array.from({ length: buffer }, (_, index) => copyCard(index - buffer));
      const after = Array.from({ length: buffer }, (_, index) => copyCard(index));
      track.prepend(...before);
      track.append(...after);
      const slides = [...before, ...cards, ...after];

      function centerOf(element) {
        const bounds = element.getBoundingClientRect();
        return bounds.left + bounds.width / 2;
      }

      function currentIndex() {
        const center = centerOf(track);
        return slides.reduce((closest, card, index) =>
          Math.abs(centerOf(card) - center) < Math.abs(centerOf(slides[closest]) - center) ? index : closest, 0);
      }

      function centerCard(index, instant = false) {
        track.scrollTo({
          left: track.scrollLeft + centerOf(slides[index]) - centerOf(track),
          behavior: instant || reducedMotion.matches ? 'instant' : 'smooth',
        });
      }

      const transition = { duration: 340, easing: 'cubic-bezier(.22,.72,.25,1)' };

      function measure(card) {
        const bounds = card.getBoundingClientRect();
        const title = card.querySelector('.card-title');
        const label = title.getBoundingClientRect();
        return { bounds, title, x: label.left - bounds.left, y: label.top - bounds.top };
      }

      function animateCard(card, from, expanding) {
        const to = measure(card);
        const narrow = 'inset(0 6%)';
        const wide = 'inset(0 0%)';
        card.animate([
          { height: `${from.bounds.height}px`, minBlockSize: '0', clipPath: expanding ? narrow : wide },
          { height: `${to.bounds.height}px`, minBlockSize: '0', clipPath: expanding ? wide : narrow },
        ], transition);
        to.title.animate([
          { transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)` },
          { transform: 'translate(0, 0)' },
        ], transition);
      }

      function fadeDetails(card, outgoing) {
        const body = card.querySelector('.card-body');
        if (!outgoing) {
          body.querySelectorAll(':scope > :not(.card-title)').forEach(detail => {
            detail.animate([{ opacity: 0, transform: 'translateY(5px)' }, { opacity: 1, transform: 'translateY(0)' }],
              { ...transition, duration: 240, delay: 100, fill: 'backwards' });
          });
          return;
        }
        // Garder une copie des détails le temps de leur fondu, hors du flux de la carte.
        const snapshot = body.cloneNode(true);
        snapshot.className = 'lbdr-partie-details-sortants';
        snapshot.setAttribute('aria-hidden', 'true');
        snapshot.querySelector('.card-title').style.visibility = 'hidden';
        snapshot.style.top = `${body.getBoundingClientRect().top - card.getBoundingClientRect().top}px`;
        card.append(snapshot);
        snapshot.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 165 }).finished.then(() => snapshot.remove());
      }

      function highlight(index, instant = false) {
        const incoming = slides[index];
        const outgoing = activeCard;
        if (incoming === outgoing) return;
        const animate = outgoing && !instant && !reducedMotion.matches;
        const collapsed = animate ? measure(incoming) : null;
        const expanded = animate ? measure(outgoing) : null;
        if (animate) fadeDetails(outgoing, true);
        outgoing?.classList.remove('lbdr-partie-centree');
        activeCard = incoming;
        incoming.classList.add('lbdr-partie-centree');
        if (animate) {
          animateCard(outgoing, expanded, false);
          animateCard(incoming, collapsed, true);
          fadeDetails(incoming, false);
        }
      }

      function settle() {
        const index = currentIndex();
        const original = buffer + wrap(index - buffer);
        if (index !== original) {
          highlight(original, activeCard === slides[index]);
          centerCard(original, true);
        } else {
          highlight(index);
        }
      }

      function move(direction) {
        settle();
        const target = currentIndex() + direction;
        commanded = true;
        highlight(target);
        centerCard(target);
      }

      function restart() {
        clearTimeout(timer);
        if (reducedMotion.matches || !visible || document.hidden || carousel.matches(':hover, :focus-within')) return;
        timer = setTimeout(() => {
          move(1);
          restart();
        }, 6500);
      }

      const initial = buffer + (cards.length > 2 ? 1 : 0);
      highlight(initial);
      track.classList.add('lbdr-parties-piste');
      centerCard(initial, true);
      track.addEventListener('pointerdown', () => { commanded = false; });
      track.addEventListener('scroll', () => {
        if (!commanded) highlight(currentIndex());
        restart();
      }, { passive: true });
      track.addEventListener('scrollend', () => {
        settle();
        commanded = false;
      });
      track.addEventListener('focusin', event => {
        const index = cards.indexOf(event.target);
        if (index < 0) return;
        highlight(buffer + index);
        centerCard(buffer + index, true);
      });
      for (const [button, direction] of [[previous, -1], [next, 1]]) {
        button.addEventListener('click', () => {
          move(direction);
          restart();
        });
      }

      reducedMotion.addEventListener('change', restart);
      carousel.addEventListener('pointerenter', restart);
      carousel.addEventListener('pointerleave', restart);
      carousel.addEventListener('focusin', restart);
      carousel.addEventListener('focusout', () => requestAnimationFrame(restart));
      document.addEventListener('visibilitychange', restart);
      new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        restart();
      }, { threshold: 0.5 }).observe(track);
    });
    document.querySelectorAll('[data-crom-carousel="true"]').forEach(function (root) {
        // Also protect previews if a theme loads this script in an editor iframe.
        if (root.closest('[inert], .crom-editor-preview') || root.dataset.cromReady) return;
        root.dataset.cromReady = 'true';
        const track=root.querySelector('.carousel'), slides=Array.from(track.children);
        if(slides.length<2) return;
        const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
        let index=0, paused=false, timer;
        function position() {
            const box=track.getBoundingClientRect();
            index=slides.reduce((best,slide,i)=>Math.abs(slide.getBoundingClientRect().left-box.left)<Math.abs(slides[best].getBoundingClientRect().left-box.left)?i:best,0);
            root.querySelector('[data-crom-position]').textContent=(index+1)+' / '+slides.length;
        }
        function move(direction) {
            index=(index+direction+slides.length)%slides.length;
            track.scrollTo({left:slides[index].offsetLeft-slides[0].offsetLeft,behavior:reduced.matches?'instant':'smooth'});
        }
        function stop() { clearInterval(timer); }
        function start() {
            stop();
            if(root.dataset.autoplay==='true' && !paused && !reduced.matches && !document.hidden && !root.matches(':hover') && !root.contains(document.activeElement)) timer=setInterval(()=>move(1),Number(root.dataset.delay)*1000);
        }
        root.querySelector('[data-crom-prev]').addEventListener('click',()=>move(-1));
        root.querySelector('[data-crom-next]').addEventListener('click',()=>move(1));
        const pause=root.querySelector('[data-crom-pause]');
        if(pause) pause.addEventListener('click',function () { paused=!paused; pause.textContent=paused?'Reprendre':'Pause'; pause.setAttribute('aria-pressed',String(paused)); start(); });
        root.addEventListener('mouseenter',stop); root.addEventListener('mouseleave',start);
        root.addEventListener('focusin',stop); root.addEventListener('focusout',()=>setTimeout(start,0));
        document.addEventListener('visibilitychange',start); reduced.addEventListener('change',start);
        track.addEventListener('scroll',position,{passive:true}); window.addEventListener('resize',position);
        start();
    });
})();
