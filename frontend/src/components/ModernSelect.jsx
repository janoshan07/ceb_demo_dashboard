import { useState, useEffect, useRef } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import './ModernSelect.css';

/**
 * Modern custom dropdown select with icon prefix, smooth chevron rotation,
 * focus ring, and floating animated option menu.
 */
const ModernSelect = ({
  value,
  onChange,
  options = [],
  icon: Icon = null,
  prefix = null,
  placeholder = 'Select...',
  ariaLabel,
  inline = false,
  size = 'md',
  highlightFiltered = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;

    const handleOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };

    const handleKey = (e) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  const normalizedOptions = options.map((opt) =>
    typeof opt === 'object' && opt !== null
      ? { value: opt.value, label: opt.label }
      : { value: opt, label: String(opt) }
  );

  const selected = normalizedOptions.find((o) => o.value === value);
  const isFilteredVal = Boolean(value && value !== 'ALL');
  const sizeClass = size === 'sm' ? ' ms-trigger--sm' : size === 'xs' ? ' ms-trigger--xs' : '';
  const filteredClass = isFilteredVal
    ? (highlightFiltered ? ' is-filtered-accent' : ' is-filtered')
    : '';

  return (
    <div ref={wrapRef} className={`ms-wrap${inline ? ' ms-wrap--inline' : ''}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((prev) => !prev)}
        className={`ms-trigger${sizeClass}${isOpen ? ' is-open' : ''}${filteredClass}`}
      >
        <span className="ms-trigger-left">
          {prefix ? (
            <span className="ms-trigger-prefix">
              {Icon && <Icon size={12} className="ms-trigger-icon" />}
              <span>{prefix}:</span>
            </span>
          ) : (
            Icon && <Icon size={14} className="ms-trigger-icon" />
          )}
          <span className="ms-trigger-value">
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown size={13} className="ms-chevron" />
      </button>

      {isOpen && (
        <div className="ms-menu" role="listbox" aria-label={ariaLabel}>
          {normalizedOptions.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={String(opt.value)}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setIsOpen(false);
                }}
                className={`ms-option${isSelected ? ' is-selected' : ''}`}
              >
                <span className="ms-option-label">{opt.label}</span>
                {isSelected && <Check size={14} className="ms-check" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ModernSelect;
