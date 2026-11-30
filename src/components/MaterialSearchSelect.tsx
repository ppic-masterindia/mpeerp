import React, { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Search, X } from 'lucide-react';
import { RawMaterial } from '../types/inventory';
import { formatNumber } from '../utils/storage';

export type MaterialSelectField = 'both' | 'sku' | 'name';

interface MaterialSearchSelectProps {
  materials: RawMaterial[];
  value: string;
  onChange: (materialId: string) => void;
  field?: MaterialSelectField;
  label?: string;
  showQualityInspection?: boolean;
  prioritizeQualityInspection?: boolean;
  showBlocLoc?: boolean;
  prioritizeBlocLoc?: boolean;
  compact?: boolean;
  placeholder?: string;
}

interface DropdownCoords {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
}

export const MaterialSearchSelect: React.FC<MaterialSearchSelectProps> = ({
  materials,
  value,
  onChange,
  field = 'both',
  label = 'Select Material',
  showQualityInspection = false,
  prioritizeQualityInspection = false,
  showBlocLoc = false,
  prioritizeBlocLoc = false,
  compact = false,
  placeholder,
}) => {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [coords, setCoords] = useState<DropdownCoords | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectedMaterial = useMemo(
    () => (value ? materials.find((m) => m.id === value) : undefined),
    [materials, value]
  );

  const resolvedPlaceholder =
    placeholder ??
    (field === 'sku'
      ? 'Item code...'
      : field === 'name'
        ? 'Item description...'
        : 'Type RM/FG code or description...');

  const MAX_DROPDOWN_RESULTS = 60;
  const deferredQuery = useDeferredValue(query);
  const trimmedQuery = deferredQuery.trim().toLowerCase();

  const { visibleMaterials, totalMatchCount } = useMemo(() => {
    let matches: RawMaterial[];

    if (!trimmedQuery) {
      matches = [...materials];
    } else {
      matches = materials.filter((m) => {
        const skuLow = m.sku.toLowerCase();
        const nameLow = m.name.toLowerCase();
        return skuLow.includes(trimmedQuery) || nameLow.includes(trimmedQuery);
      });

      // Prioritize prefix matches on the active field (sku vs name)
      matches.sort((a, b) => {
        const aPrimary = (field === 'name' ? a.name : a.sku).toLowerCase();
        const bPrimary = (field === 'name' ? b.name : b.sku).toLowerCase();
        const aExact = aPrimary === trimmedQuery ? 0 : aPrimary.startsWith(trimmedQuery) ? 1 : 2;
        const bExact = bPrimary === trimmedQuery ? 0 : bPrimary.startsWith(trimmedQuery) ? 1 : 2;
        if (aExact !== bExact) return aExact - bExact;
        return aPrimary.localeCompare(bPrimary);
      });
    }

    if (prioritizeQualityInspection && matches.length > 1) {
      matches.sort((a, b) => (b.qualityInspectionQty || 0) - (a.qualityInspectionQty || 0));
    } else if (prioritizeBlocLoc && matches.length > 1) {
      matches.sort((a, b) => (b.blocLocQty || 0) - (a.blocLocQty || 0));
    }

    return {
      visibleMaterials: matches.slice(0, MAX_DROPDOWN_RESULTS),
      totalMatchCount: matches.length,
    };
  }, [materials, trimmedQuery, field, prioritizeBlocLoc, prioritizeQualityInspection]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [trimmedQuery, isOpen]);

  // Update floating portal position when open or on scroll/resize
  const updatePosition = () => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const minW = field === 'sku' ? 320 : 360;
    const width = Math.min(Math.max(rect.width, compact ? minW : rect.width), window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    const spaceBelow = window.innerHeight - rect.bottom;
    const flipAbove = spaceBelow < 250 && rect.top > 250;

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
    if (!isOpen) return;
    updatePosition();
    const handleScrollOrResize = () => updatePosition();
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, field, compact]);

  // Close when clicking outside both anchor and portal dropdown
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const inAnchor = containerRef.current?.contains(target);
      const inDropdown = dropdownRef.current?.contains(target);
      if (!inAnchor && !inDropdown) {
        tryAutoMatchExact();
        setIsOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, query, materials]);

  const tryAutoMatchExact = () => {
    const q = query.trim().toLowerCase();
    if (!q) return false;
    const exact = materials.find(
      (m) => m.sku.toLowerCase() === q || m.name.toLowerCase() === q
    );
    if (exact) {
      onChange(exact.id);
      return true;
    }
    return false;
  };

  const handleSelect = (mat: RawMaterial) => {
    onChange(mat.id);
    setQuery('');
    setIsOpen(false);
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    onChange('');
    setQuery('');
    setIsOpen(true);
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 0);
  };

  const handleStartEdit = () => {
    setQuery('');
    setIsOpen(true);
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      if (visibleMaterials.length === 0) return;
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % visibleMaterials.length);
    } else if (e.key === 'ArrowUp') {
      if (visibleMaterials.length === 0) return;
      e.preventDefault();
      setHighlightedIndex(
        (prev) => (prev - 1 + visibleMaterials.length) % visibleMaterials.length
      );
    } else if (e.key === 'Enter') {
      if (isOpen && visibleMaterials[highlightedIndex]) {
        e.preventDefault();
        handleSelect(visibleMaterials[highlightedIndex]);
      } else if (tryAutoMatchExact()) {
        e.preventDefault();
        setQuery('');
        setIsOpen(false);
      }
    } else if (e.key === 'Tab') {
      if (query.trim().length > 0) {
        if (!tryAutoMatchExact() && visibleMaterials.length === 1) {
          onChange(visibleMaterials[0].id);
        }
      }
      setQuery('');
      setIsOpen(false);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      setQuery('');
    }
  };

  const showSelectedDisplay = Boolean(selectedMaterial && !isOpen);

  return (
    <div ref={containerRef} className="relative w-full">
      {!compact && label && (
        <label className="block text-xs font-medium text-slate-700 mb-1">{label}</label>
      )}

      {showSelectedDisplay && selectedMaterial ? (
        <div
          role="button"
          tabIndex={0}
          onClick={handleStartEdit}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleStartEdit();
            }
          }}
          title={`${selectedMaterial.sku} — ${selectedMaterial.name}`}
          aria-label={`${label}: ${selectedMaterial.sku} ${selectedMaterial.name}. Click to change`}
          className={`w-full text-left border border-slate-300 hover:border-red-400 rounded-md bg-white flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
            compact ? 'px-2 py-1 text-xs min-h-[28px]' : 'px-2.5 py-1.5 text-xs min-h-[34px]'
          }`}
        >
          {field === 'sku' ? (
            <span className="font-mono text-xs font-semibold text-slate-900 truncate">
              {selectedMaterial.sku}
            </span>
          ) : field === 'name' ? (
            <span className="text-xs font-medium text-slate-900 truncate">
              {selectedMaterial.name}
            </span>
          ) : compact ? (
            <div className="min-w-0 flex-1 flex items-center gap-1.5">
              <span className="font-mono text-[11px] font-semibold text-slate-800 shrink-0">
                {selectedMaterial.sku}
              </span>
              <span className="text-slate-400">·</span>
              <span className="font-medium text-slate-900 truncate">{selectedMaterial.name}</span>
            </div>
          ) : (
            <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className="font-mono text-xs font-semibold text-slate-800 shrink-0">
                {selectedMaterial.sku}
              </span>
              <span className="text-slate-400">·</span>
              <span className="font-medium text-slate-900 truncate">{selectedMaterial.name}</span>
              <span className="text-[11px] text-slate-500 font-mono tabular-nums shrink-0">
                ({formatNumber(selectedMaterial.currentStock)} {selectedMaterial.unit}
                {showQualityInspection
                  ? ` · QI ${formatNumber(selectedMaterial.qualityInspectionQty || 0)}`
                  : ''}
                {showBlocLoc
                  ? ` · Bloc ${formatNumber(selectedMaterial.blocLocQty || 0)}`
                  : ''}
                )
              </span>
            </div>
          )}

          <button
            type="button"
            onMouseDown={handleClear}
            className="text-slate-400 hover:text-slate-700 p-0.5 rounded shrink-0"
            aria-label="Clear selected material"
            title="Clear selection"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      ) : (
        <div className="relative">
          {field === 'both' && (
            <Search
              className={`text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${
                compact ? 'w-3.5 h-3.5' : 'w-4 h-4'
              }`}
            />
          )}
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onFocus={() => setIsOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              if (!isOpen) setIsOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              selectedMaterial
                ? field === 'sku'
                  ? selectedMaterial.sku
                  : field === 'name'
                    ? selectedMaterial.name
                    : `${selectedMaterial.sku} · ${selectedMaterial.name}`
                : resolvedPlaceholder
            }
            aria-label={label}
            autoComplete="off"
            className={`w-full bg-white border border-slate-300 rounded-md focus:outline-none focus:border-red-600 ${
              field === 'sku' ? 'font-mono' : ''
            } ${
              field === 'both'
                ? compact
                  ? 'pl-8 pr-7 py-1 text-xs'
                  : 'pl-9 pr-8 py-2 text-sm'
                : compact
                  ? 'px-2 pr-6 py-1 text-xs'
                  : 'px-2.5 pr-7 py-1.5 text-xs'
            }`}
          />
          {(query || selectedMaterial) && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                if (query) {
                  setQuery('');
                  searchInputRef.current?.focus();
                } else {
                  setIsOpen(false);
                }
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
              aria-label="Clear search"
              tabIndex={-1}
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      {/* Portal Dropdown — Never clipped by overflow-x-auto tables or modals */}
      {isOpen &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              left: coords.left,
              width: coords.width,
              zIndex: 9999,
            }}
            className="bg-white border border-slate-300 rounded-md shadow-xl overflow-hidden"
          >
            <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              <span>
                {field === 'sku'
                  ? 'Select Item Code (auto-fills description)'
                  : field === 'name'
                    ? 'Select Item Description (auto-fills code)'
                    : 'Select Material'}
              </span>
              <span className="font-mono tabular-nums">{totalMatchCount} items</span>
            </div>
            <ul role="listbox" className="max-h-60 overflow-y-auto divide-y divide-slate-100">
              {visibleMaterials.length === 0 ? (
                <li className="px-3.5 py-4 text-center text-xs text-slate-500">
                  {materials.length === 0
                    ? 'No materials available in Materials List.'
                    : `No material matches "${query.trim()}".`}
                </li>
              ) : (
                <>
                  {visibleMaterials.map((mat, idx) => {
                    const isSelected = mat.id === selectedMaterial?.id;
                    const isHighlighted = idx === highlightedIndex;
                    const qiQty = mat.qualityInspectionQty || 0;
                    const blocQty = mat.blocLocQty || 0;

                    return (
                      <li key={mat.id} role="option" aria-selected={isSelected}>
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleSelect(mat);
                          }}
                          onMouseEnter={() => setHighlightedIndex(idx)}
                          className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors ${
                            isHighlighted
                              ? 'bg-red-50'
                              : isSelected
                                ? 'bg-slate-50'
                                : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-semibold text-red-800 shrink-0">
                                {mat.sku}
                              </span>
                              <span className="text-xs font-medium text-slate-900 truncate">
                                {mat.name}
                              </span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[11px] text-slate-500 font-mono tabular-nums">
                              <span>
                                Stock: {formatNumber(mat.currentStock)} {mat.unit}
                              </span>
                              {mat.hsnCode && <span>HSN: {mat.hsnCode}</span>}
                              {showQualityInspection && (
                                <span className={qiQty > 0 ? 'text-amber-700 font-semibold' : ''}>
                                  QI: {formatNumber(qiQty)} {mat.unit}
                                </span>
                              )}
                              {showBlocLoc && (
                                <span className={blocQty > 0 ? 'text-red-700 font-semibold' : ''}>
                                  Bloc: {formatNumber(blocQty)} {mat.unit}
                                </span>
                              )}
                            </div>
                          </div>
                          {isSelected && <Check className="w-3.5 h-3.5 text-red-700 shrink-0" />}
                        </button>
                      </li>
                    );
                  })}
                  {totalMatchCount > visibleMaterials.length && (
                    <li className="px-3 py-1.5 bg-slate-50 text-[11px] text-slate-500 text-center">
                      Showing top {visibleMaterials.length} of{' '}
                      <span className="font-mono font-semibold text-slate-700">
                        {formatNumber(totalMatchCount)}
                      </span>{' '}
                      — type to filter further
                    </li>
                  )}
                </>
              )}
            </ul>
          </div>,
          document.body
        )}
    </div>
  );
};
