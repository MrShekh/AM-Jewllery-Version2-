"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { smartFilterAndRank } from "@/lib/smart-search";

export interface SearchableSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  searchText?: string;
}

interface SearchableSelectProps {
  options: SearchableSelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  emptyOptionLabel?: string;
  searchPlaceholder?: string;
  className?: string;
  disabled?: boolean;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  options,
  value,
  onChange,
  placeholder = "Select...",
  emptyOptionLabel,
  searchPlaceholder = "Type to search (name, code, phone)...",
  className = "",
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightIndex, setHighlightIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim();
    if (!q) return options;
    return smartFilterAndRank(options, q, (opt) => [
      { text: opt.label, weight: 1.4 },
      { text: opt.sublabel || "", weight: 1.1 },
      { text: opt.searchText || "", weight: 1.0 },
    ]);
  }, [options, query]);

  const menuItems = useMemo(() => {
    const list: Array<SearchableSelectOption & { isEmptyChoice?: boolean }> = [];
    if (emptyOptionLabel !== undefined) {
      list.push({
        value: "",
        label: emptyOptionLabel,
        isEmptyChoice: true,
      });
    }
    return list.concat(filteredOptions);
  }, [emptyOptionLabel, filteredOptions]);

  useEffect(() => {
    if (!open) return;
    setHighlightIndex(0);
    const t = setTimeout(() => {
      inputRef.current?.focus();
    }, 10);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    setHighlightIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  function handleSelect(val: string) {
    onChange(val);
    setOpen(false);
    setQuery("");
  }

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded-xs bg-white text-left transition-colors ${
          disabled
            ? "opacity-60 cursor-not-allowed bg-slate-100"
            : "hover:border-slate-400 cursor-pointer focus:outline-none focus:ring-1 focus:ring-amber-500"
        }`}
      >
        <span
          className={`truncate ${
            selectedOption ? "text-slate-900 font-medium" : "text-slate-500"
          }`}
        >
          {selectedOption
            ? selectedOption.sublabel
              ? `${selectedOption.label} (${selectedOption.sublabel})`
              : selectedOption.label
            : emptyOptionLabel || placeholder}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {value && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              title="Clear selection"
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
                setQuery("");
              }}
              className="p-0.5 text-slate-400 hover:text-slate-700 rounded-xs"
            >
              <X className="w-3 h-3" />
            </span>
          )}
          <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
        </span>
      </button>

      {open && (
        <div className="absolute left-0 right-0 mt-1 z-50 min-w-[260px] bg-white border border-slate-300 rounded-md shadow-xl overflow-hidden">
          <div className="p-2 border-b border-slate-200 bg-slate-50 flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setHighlightIndex((i) =>
                    menuItems.length ? (i + 1) % menuItems.length : 0
                  );
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setHighlightIndex((i) =>
                    menuItems.length
                      ? (i - 1 + menuItems.length) % menuItems.length
                      : 0
                  );
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  const chosen = menuItems[highlightIndex] || menuItems[0];
                  if (chosen) {
                    handleSelect(chosen.value);
                  }
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setOpen(false);
                }
              }}
              placeholder={searchPlaceholder}
              className="w-full text-xs bg-white px-2 py-1 border border-slate-300 rounded-xs focus:outline-none focus:border-amber-600"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
            {menuItems.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-500">
                No matching results for &ldquo;{query}&rdquo;
              </div>
            ) : (
              menuItems.map((item, idx) => {
                const isSelected = item.value === value;
                const isHighlighted = idx === highlightIndex;
                return (
                  <button
                    key={`${item.value}-${idx}`}
                    type="button"
                    onMouseEnter={() => setHighlightIndex(idx)}
                    onClick={() => handleSelect(item.value)}
                    className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 cursor-pointer ${
                      isHighlighted
                        ? "bg-amber-50 text-slate-900"
                        : isSelected
                        ? "bg-emerald-50/70 text-emerald-900"
                        : "hover:bg-slate-50 text-slate-800"
                    }`}
                  >
                    <span
                      className={`truncate ${
                        item.isEmptyChoice ? "text-slate-500 italic" : "font-medium"
                      }`}
                    >
                      {item.label}
                    </span>
                    {item.sublabel && (
                      <span className="text-[11px] font-mono text-slate-500 shrink-0">
                        {item.sublabel}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>

          <div className="px-2.5 py-1 bg-slate-50 border-t border-slate-200 text-[10px] text-slate-500 flex items-center justify-between">
            <span>{filteredOptions.length} match{filteredOptions.length === 1 ? "" : "es"}</span>
            <span>↑↓ Move · Enter Select · Esc Close</span>
          </div>
        </div>
      )}
    </div>
  );
};
