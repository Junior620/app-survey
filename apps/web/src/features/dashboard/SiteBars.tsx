import { Link } from 'react-router-dom';
import { plantersQuery } from '../../app/urlState';
import type { SiteProgress } from '../../domain/planters';
import type { Scope } from '../../domain/types';
import { formatNumber, formatPercent } from '../../lib/format';

/** One measure (planters with their annual survey), one hue: 12 px bars, value at the right, each row opens the site's planters. */
export function SiteBars({ bars, scope }: { bars: SiteProgress[]; scope: Scope }) {
  return (
    <ul className="bars">
      {bars.map((bar) => (
        <li key={bar.siteId}>
          <Link className="bar-row" to={`/planteurs${plantersQuery({ ...scope, siteId: bar.siteId })}`}>
            <span className="name">{bar.siteName}</span>
            {bar.rate == null ? <span className="val na">Aucun planteur</span> : <span className="val">{formatPercent(bar.rate)}</span>}
            <span className="bar-track" aria-hidden="true">
              {bar.rate != null && <span className="bar-fill" style={{ width: `${Math.max(bar.rate * 100, bar.rate > 0 ? 2 : 0)}%` }} />}
            </span>
            {bar.rate != null && (
              <span className="sub">
                {formatNumber(bar.finalized)} {bar.finalized > 1 ? 'planteurs' : 'planteur'} sur {formatNumber(bar.total)}
              </span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}
