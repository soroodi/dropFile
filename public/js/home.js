import { h, icon, faNum } from './core.js';
import { t } from './i18n.js';

const QR_PATTERN = [
  '111111101',
  '100000101',
  '101110101',
  '101110100',
  '101110101',
  '100000101',
  '111111101',
  '000000011',
  '101110101'
];

function decorativeQr() {
  const grid = h('div', { class: 'art-qr-grid' });
  for (const row of QR_PATTERN) {
    for (const cell of row) {
      grid.appendChild(h('span', { class: cell === '1' ? 'on' : '' }));
    }
  }
  return h('div', { class: 'art-qr' }, grid);
}

function buildArt() {
  return h('div', { class: 'hero-art', 'aria-hidden': 'true' },
    h('div', { class: 'art-halo' }),
    h('div', { class: 'art-ring art-ring-one' }),
    h('div', { class: 'art-ring art-ring-two' }),

    h('div', { class: 'art-device art-device-sender' },
      h('div', { class: 'art-device-top' },
        h('span', { class: 'art-dot art-dot-live' }),
        h('span', null, t('home.art.roomTop'))
      ),
      decorativeQr(),
      h('div', { class: 'art-code', dir: 'ltr' },
        ...['4', '8', '2', '9', '1', '6'].map((digit) => h('span', null, digit))
      ),
      h('div', { class: 'art-caption' }, icon('shield'), t('home.art.codeCaption'))
    ),

    h('div', { class: 'art-beam' },
      h('span', { class: 'art-beam-line' }),
      h('span', { class: 'art-packet art-packet-text' }, icon('text'), t('home.art.packetText')),
      h('span', { class: 'art-packet art-packet-image' }, icon('image')),
      h('span', { class: 'art-packet art-packet-pdf' }, icon('pdf'), 'PDF')
    ),

    h('div', { class: 'art-device art-device-receiver' },
      h('div', { class: 'art-rec-head' },
        h('span', { class: 'art-rec-check' }, icon('check')),
        h('span', null, t('home.art.bothSend'))
      ),
      h('div', { class: 'art-file-row' },
        h('span', { class: 'art-file-tile tile-blue' }, icon('image')),
        h('div', { class: 'art-lines' }, h('i', { class: 'w-70' }), h('i', { class: 'w-45' }))
      ),
      h('div', { class: 'art-file-row' },
        h('span', { class: 'art-file-tile tile-mint' }, icon('music')),
        h('div', { class: 'art-lines' }, h('i', { class: 'w-55' }), h('i', { class: 'w-35' }))
      ),
      h('div', { class: 'art-file-row' },
        h('span', { class: 'art-file-tile tile-amber' }, icon('pdf')),
        h('div', { class: 'art-lines' }, h('i', { class: 'w-65' }), h('i', { class: 'w-40' }))
      ),
      h('div', { class: 'art-download-btn' }, icon('send'), t('home.art.sendReceive'))
    ),

    h('div', { class: 'art-badge art-badge-shield' }, icon('shield'), t('home.art.verified')),
    h('div', { class: 'art-badge art-badge-wifi' }, icon('wifi'), t('home.art.noInternet'))
  );
}

export function renderHome(root) {
  const hero = h('section', { class: 'hero' },
    h('div', { class: 'hero-copy' },
      h('span', { class: 'eyebrow' }, icon('sparkles'), t('home.eyebrow')),
      h('h1', { class: 'hero-title' },
        t('home.titlePre'),
        h('span', { class: 'grad-text' }, t('home.titleHi')),
        t('home.titlePost')
      ),
      h('p', { class: 'lead' }, t('home.lead')),
      h('div', { class: 'hero-actions' },
        h('a', { class: 'btn btn-primary btn-xl', href: '/send', dataset: { link: '' } },
          icon('qr'), t('home.createRoom')
        ),
        h('a', { class: 'btn btn-ghost btn-xl', href: '/receive', dataset: { link: '' } },
          icon('scan'), t('home.joinRoom')
        )
      ),
      h('ul', { class: 'trust-row', 'aria-label': t('home.trustAria') },
        h('li', null, icon('shield'), t('home.trust1')),
        h('li', null, icon('file'), t('home.trust2')),
        h('li', null, icon('wifi'), t('home.trust3'))
      )
    ),
    buildArt()
  );

  const roles = h('section', { class: 'role-grid', 'aria-label': t('home.rolesAria') },
    h('a', { class: 'role-card role-send', href: '/send', dataset: { link: '' } },
      h('div', { class: 'role-icon' }, icon('qr')),
      h('div', { class: 'role-body' },
        h('span', { class: 'role-kicker' }, t('home.roleSendKicker')),
        h('h2', null, t('home.roleSendTitle')),
        h('p', null, t('home.roleSendText')),
        h('span', { class: 'role-cta' }, t('home.roleSendCta'), icon('arrowLeft'))
      ),
      h('span', { class: 'role-glow' })
    ),
    h('a', { class: 'role-card role-receive', href: '/receive', dataset: { link: '' } },
      h('div', { class: 'role-icon' }, icon('scan')),
      h('div', { class: 'role-body' },
        h('span', { class: 'role-kicker' }, t('home.roleJoinKicker')),
        h('h2', null, t('home.roleJoinTitle')),
        h('p', null, t('home.roleJoinText')),
        h('span', { class: 'role-cta' }, t('home.roleJoinCta'), icon('arrowLeft'))
      ),
      h('span', { class: 'role-glow' })
    )
  );

  const how = h('section', { class: 'section' },
    h('div', { class: 'section-heading' },
      h('span', { class: 'eyebrow eyebrow-sm' }, icon('sparkles'), t('home.howEyebrow')),
      h('h2', null, t('home.howTitle')),
      h('p', null, t('home.howLead'))
    ),
    h('div', { class: 'steps-grid' },
      h('article', { class: 'step-card' },
        h('span', { class: 'step-num' }, faNum(1)),
        h('div', { class: 'step-icon' }, icon('qr')),
        h('h3', null, t('home.step1Title')),
        h('p', null, t('home.step1Text'))
      ),
      h('article', { class: 'step-card' },
        h('span', { class: 'step-num' }, faNum(2)),
        h('div', { class: 'step-icon' }, icon('scan')),
        h('h3', null, t('home.step2Title')),
        h('p', null, t('home.step2Text'))
      ),
      h('article', { class: 'step-card' },
        h('span', { class: 'step-num' }, faNum(3)),
        h('div', { class: 'step-icon' }, icon('send')),
        h('h3', null, t('home.step3Title')),
        h('p', null, t('home.step3Text'))
      )
    )
  );

  const features = h('section', { class: 'feature-grid', 'aria-label': t('home.featuresAria') },
    h('article', { class: 'feature-card' },
      h('span', { class: 'feature-icon tone-blue' }, icon('shield')),
      h('h3', null, t('home.f1Title')),
      h('p', null, t('home.f1Text'))
    ),
    h('article', { class: 'feature-card' },
      h('span', { class: 'feature-icon tone-teal' }, icon('file')),
      h('h3', null, t('home.f2Title')),
      h('p', null, t('home.f2Text'))
    ),
    h('article', { class: 'feature-card' },
      h('span', { class: 'feature-icon tone-indigo' }, icon('wifi')),
      h('h3', null, t('home.f3Title')),
      h('p', null, t('home.f3Text'))
    ),
    h('article', { class: 'feature-card' },
      h('span', { class: 'feature-icon tone-amber' }, icon('phone')),
      h('h3', null, t('home.f4Title')),
      h('p', null, t('home.f4Text'))
    )
  );

  const notice = h('section', { class: 'notice-banner' },
    h('div', { class: 'notice-icon' }, icon('wifi')),
    h('div', { class: 'notice-body' },
      h('h3', null, t('home.noticeTitle')),
      h('p', null, t('home.noticeText'))
    )
  );

  const fragment = h('div', { class: 'home-page' }, hero, roles, how, features, notice);
  root.replaceChildren(fragment);
}
