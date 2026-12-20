import { Link } from 'react-router-dom';
import { listQuery } from '../../app/urlState';
import { ANNUAL_TEMPLATE_KEY } from '../../domain/indicators';
import type { Scope, SiteBar } from '../../domain/types';
import { formatPercent } from '../../lib/format';

/** One measure (coverage), one hue: 12 px bars with a rounded end, value at the right, each row opens the site's list. */
export function SiteBars({ bars, scope }: { bars: SiteBar[]; scope: Scope }) {
  if (bars.length === 0) return <p className="muted">Aucun site.</p>;
  return (
    <ul className="bars">
      {bars.map((bar) => {
        const rate = bar.targetCount ? (bar.covered ?? 0) / bar.targetCount : null;
        return (
          <li key={bar.siteId}>
            <Link className="bar-row" to={`/reponses${listQuery({ ...scope, siteId: bar.siteId }, { questionnaire: ANNUAL_TEMPLATE_KEY, status: 'finalisee' })}`}>
              <span className="name">{bar.siteName}</span>
              {rate == null ? <span className="val na">Cible non renseignée</span> : <span className="val">{formatPercent(rate)}</span>}
              <span className="bar-track" aria-hidden="true">
                {rate != null && <span className="bar-fill" style={{ width: `${Math.max(rate * 100, rate > 0 ? 2 : 0)}%` }} />}
              </span>
              <span className="sub">
                {rate == null
                  ? `${bar.finalized} enquête${bar.finalized > 1 ? 's' : ''} finalisée${bar.finalized > 1 ? 's' : ''}`
                  : `${bar.covered} planteurs sur ${bar.targetCount} · ${bar.finalized} enquête${bar.finalized > 1 ? 's' : ''} finalisée${bar.finalized > 1 ? 's' : ''}`}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
