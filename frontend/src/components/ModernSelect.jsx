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
  placeholder = 'Select...',
  ariaLabel,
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

  return (
    <div ref={wrapRef} className="ms-wrap">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((prev) => !prev)}
        className={`ms-trigger${isOpen ? ' is-open' : ''}${value && value !== 'ALL' ? ' is-filtered' : ''}`}
      >
        <span className="ms-trigger-left">
          {Icon && <Icon size={14} className="ms-trigger-icon" />}
          <span className="ms-trigger-value">
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown size={14} className="ms-chevron" />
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
