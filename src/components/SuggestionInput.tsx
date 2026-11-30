import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export interface SuggestionOption {
  value: string;
  label?: string;
  meta?: string;
}

interface SuggestionInputProps {
  value: string;
  onChange: (value: string) => void;
  suggestions: Array<string | SuggestionOption>;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  mono?: boolean;
  ariaLabel?: string;
  className?: string;
  onSelectOption?: (opt: SuggestionOption) => void;
}

interface DropdownCoords {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
}

export const SuggestionInput: React.FC<SuggestionInputProps> = ({
  value,
  onChange,
  suggestions,
  placeholder = '',
  disabled = false,
  required = false,
  mono = false,
  ariaLabel,
  className = '',
  onSelectOption,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [coords, setCoords] = useState<DropdownCoords | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLUListElement>(null);

  const normalizedOptions = useMemo<SuggestionOption[]>(() => {
    return suggestions.map((item) =>
      typeof item === 'string' ? { value: item, label: item } : item
    );
  }, [suggestions]);

  const query = value.trim().toLowerCase();

  const matches = useMemo(() => {
    if (!query) return normalizedOptions.slice(0, 12);
    return normalizedOptions
      .filter((opt) => {
        const valMatch = opt.value.toLowerCase().includes(query);
        const lblMatch = (opt.label || '').toLowerCase().includes(query);
        const metaMatch = (opt.meta || '').toLowerCase().includes(query);
        return valMatch || lblMatch || metaMatch;
      })
      .slice(0, 12);
  }, [normalizedOptions, query]);

  const showDropdown =
    isOpen &&
    !disabled &&
    matches.length > 0 &&
    !(query.length > 0 && matches.length === 1 && matches[0].value.toLowerCase() === query);

  useEffect(() => {
    setHighlightedIdx(0);
  }, [query, isOpen]);

  const updatePosition = () => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const width = Math.min(Math.max(rect.width, 220), window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    const spaceBelow = window.innerHeight - rect.bottom;
    const flipAbove = spaceBelow < 220 && rect.top > 220;

    if (flipAbove) {
      setCoords({
        bottom: window.innerHeight - rect.top + 4,
        left,
        width,
      });
    } else {
      setCoords({
        top: rect.bottom + 4,
        left,
        width,
      });
    }
  };

  useLayoutEffect(() => {
    if (!showDropdown) return;
    updatePosition();
    const handleScrollOrResize = () => updatePosition();
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [showDropdown]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        !containerRef.current?.contains(target) &&
        !dropdownRef.current?.contains(target)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen]);

  const handleSelect = (opt: SuggestionOption) => {
    onChange(opt.value);
    if (onSelectOption) onSelectOption(opt);
    setIsOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showDropdown) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev + 1) % matches.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev - 1 + matches.length) % matches.length);
    } else if (e.key === 'Enter' && matches[highlightedIdx]) {
      e.preventDefault();
      handleSelect(matches[highlightedIdx]);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <input
        type="text"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setIsOpen(true);
        }}
        onFocus={() => setIsOpen(true)}
        onKeyDown={handleKeyDown}
        disabled={disabled}
        required={required}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoComplete="off"
        className={`w-full px-2 py-1 pr-6 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-red-600 disabled:bg-slate-100 disabled:text-slate-500 ${
          mono ? 'font-mono' : ''
        }`}
      />
      {value && !disabled && (
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            onChange('');
            setIsOpen(false);
          }}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700"
          aria-label="Clear input"
          tabIndex={-1}
        >
          <X className="w-3 h-3" />
        </button>
      )}
      {showDropdown &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <ul
            ref={dropdownRef}
            role="listbox"
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              left: coords.left,
              width: coords.width,
              zIndex: 9999,
            }}
            className="max-h-52 overflow-y-auto bg-white border border-slate-300 rounded-md shadow-xl divide-y divide-slate-100"
          >
            {matches.map((opt, idx) => (
              <li key={`${opt.value}-${idx}`} role="option" aria-selected={idx === highlightedIdx}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelect(opt);
                  }}
                  onMouseEnter={() => setHighlightedIdx(idx)}
                  className={`w-full px-2.5 py-1.5 text-left transition-colors ${
                    idx === highlightedIdx ? 'bg-red-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <div
                    className={`text-xs font-medium text-slate-900 truncate ${
                      mono ? 'font-mono' : ''
                    }`}
                  >
                    {opt.label || opt.value}
                  </div>
                  {opt.meta && (
                    <div className="text-[11px] text-slate-500 font-mono truncate">{opt.meta}</div>
                  )}
                </button>
              </li>
            ))}
          </ul>,
          document.body
        )}
    </div>
  );
};
