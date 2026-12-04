import { ArrowLeft } from 'lucide-react';
import './PageHeader.css';

/**
 * Unified enterprise page header used across all CEB Solar workspace pages.
 * Renders an optional back/breadcrumb eyebrow, an accented icon squircle,
 * crisp title + subtitle, optional inline badges, and right-aligned actions.
 */
const PageHeader = ({
  icon: Icon,
  accent = 'blue',
  eyebrow,
  eyebrowExtras = null,
  backTo = null,
  title,
  badge = null,
  subtitle,
  actions = null,
  style = undefined,
}) => {
  const showEyebrowRow = Boolean(backTo || eyebrow || eyebrowExtras);

  return (
    <header className="ph-card" style={style}>
      <div className="ph-left">
        {showEyebrowRow && (
          <div className="ph-eyebrow-row">
            {backTo && (
              <>
                <button
                  type="button"
                  onClick={backTo.onClick}
                  className="ph-back-btn no-print"
                  title={backTo.title || `Back to ${backTo.label}`}
                >
                  <ArrowLeft size={12} />
                  <span>{backTo.label}</span>
                </button>
                {(eyebrow || eyebrowExtras) && <span className="ph-sep">/</span>}
              </>
            )}
            {eyebrow && <span className="ph-eyebrow">{eyebrow}</span>}
            {eyebrowExtras}
          </div>
        )}

        <div className="ph-main-row">
          {Icon && (
            <div className={`ph-icon-box ph-icon-box--${accent}`} aria-hidden="true">
              <Icon size={19} strokeWidth={2.1} />
            </div>
          )}
          <div className="ph-title-wrap">
            <div className="ph-title-line">
              <h1 className="ph-title">{title}</h1>
              {badge}
            </div>
            {subtitle && <p className="ph-subtitle">{subtitle}</p>}
          </div>
        </div>
      </div>

      {actions && (
        <div className="ph-actions">
          {actions}
        </div>
      )}
    </header>
  );
};

export default PageHeader;
