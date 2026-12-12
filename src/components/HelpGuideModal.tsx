"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  HelpCircle,
  Lightbulb,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import {
  HELP_CATEGORIES,
  HELP_GUIDES,
  HelpCategoryId,
  HelpLang,
  searchHelpGuides,
} from "@/lib/help-guides";

interface HelpGuideModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate?: (href: string) => void;
}

const HELP_LANG_KEY = "am_erp_help_lang";

export function HelpGuideModal({
  open,
  onClose,
  onNavigate,
}: HelpGuideModalProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [lang, setLang] = useState<HelpLang>(() => {
    if (typeof window === "undefined") return "en";
    const saved = window.localStorage.getItem(HELP_LANG_KEY);
    return saved === "hinglish" ? "hinglish" : "en";
  });
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<HelpCategoryId>("ALL");
  const [selectedId, setSelectedId] = useState<string>(HELP_GUIDES[0]?.id || "");

  const handleSetLang = (next: HelpLang) => {
    setLang(next);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(HELP_LANG_KEY, next);
    }
  };

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  const results = useMemo(
    () => searchHelpGuides(query, category),
    [query, category]
  );

  const activeGuide = useMemo(() => {
    if (results.length === 0) return null;
    return results.find((g) => g.id === selectedId) || results[0];
  }, [results, selectedId]);

  const popularGuides = useMemo(
    () => HELP_GUIDES.filter((g) => g.popular),
    []
  );

  if (!open) return null;

  const navigateTo = (href: string) => {
    onClose();
    if (onNavigate) {
      onNavigate(href);
    } else {
      router.push(href);
    }
  };

  const categoryLabelMap = new Map(
    HELP_CATEGORIES.map((c) => [c.id, c.label[lang]])
  );

  return (
    <div
      onClick={onClose}
      className="no-print hide-on-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-2 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90vh] bg-white border border-slate-300 rounded-md shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-sm bg-blue-700 text-white flex items-center justify-center">
              <HelpCircle className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 leading-tight">
                {lang === "hinglish"
                  ? "AM Jewellery Madad Kendra (Step-by-Step Guide)"
                  : "AM Jewellery Help Guide (Step-by-Step)"}
              </h2>
              <p className="text-[11px] text-slate-600">
                {lang === "hinglish"
                  ? "Kisi bhi entry ya problem ka seedha aur aasan tarika search karein"
                  : "Search any task or case for simple step-by-step instructions"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* English / Hinglish Toggle */}
            <div className="inline-flex rounded-xs border border-slate-300 bg-white p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => handleSetLang("en")}
                className={`px-2 py-1 rounded-xs cursor-pointer transition-colors ${
                  lang === "en"
                    ? "bg-blue-700 text-white"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => handleSetLang("hinglish")}
                className={`px-2 py-1 rounded-xs cursor-pointer transition-colors ${
                  lang === "hinglish"
                    ? "bg-blue-700 text-white"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                Hinglish (Easy)
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close help"
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-xs cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search + Category Pills */}
        <div className="px-4 py-2.5 border-b border-slate-200 bg-white space-y-2">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                lang === "hinglish"
                  ? "Type karein: jaise melt / galaya, wrong stone, meena, dec 2026, direct fine, iphone..."
                  : "Ask or search: e.g. melt, wrong stone, meena, dec 2026, direct fine, bill edit..."
              }
              className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm border border-slate-300 rounded-xs focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="absolute right-2.5 p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {HELP_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`px-2.5 py-1 rounded-xs text-[11px] font-semibold border cursor-pointer transition-colors ${
                  category === cat.id
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100"
                }`}
              >
                {cat.label[lang]}
              </button>
            ))}
          </div>

          {!query.trim() && category === "ALL" && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-amber-800">
                <Sparkles className="w-3 h-3" />
                {lang === "hinglish" ? "Aam Sawal:" : "Quick Topics:"}
              </span>
              {popularGuides.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setSelectedId(g.id)}
                  className={`px-2 py-0.5 rounded-xs text-[11px] border cursor-pointer transition-colors ${
                    activeGuide?.id === g.id
                      ? "bg-amber-100 text-amber-950 border-amber-400 font-semibold"
                      : "bg-amber-50/70 text-amber-900 border-amber-200 hover:bg-amber-100"
                  }`}
                >
                  {g.title[lang].split("—")[0].split("(")[0].trim()}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Body: List + Detail */}
        <div className="flex-1 min-h-0 flex flex-col md:grid md:grid-cols-[290px_1fr] overflow-hidden">
          {/* Left list of matching guides */}
          <div className="border-b md:border-b-0 md:border-r border-slate-200 overflow-y-auto max-h-44 md:max-h-none bg-slate-50/60 divide-y divide-slate-200">
            {results.length === 0 ? (
              <div className="p-4 text-xs text-slate-500 text-center space-y-2">
                <div>
                  {lang === "hinglish"
                    ? "Is search se koi topic nahi mila. Alag shabd try karein ya 'Sabhi Topics' dekhein."
                    : "No matching guide found. Try simpler keywords or reset filters."}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setCategory("ALL");
                  }}
                  className="px-2.5 py-1 text-[11px] font-semibold bg-white border border-slate-300 rounded-xs text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  {lang === "hinglish" ? "Reset Karein" : "Show All Guides"}
                </button>
              </div>
            ) : (
              results.map((guide) => {
                const isSelected = activeGuide?.id === guide.id;
                return (
                  <button
                    key={guide.id}
                    type="button"
                    onClick={() => setSelectedId(guide.id)}
                    className={`w-full text-left px-3 py-2.5 cursor-pointer transition-colors border-l-4 ${
                      isSelected
                        ? "bg-blue-50 border-l-blue-700"
                        : "bg-transparent border-l-transparent hover:bg-white"
                    }`}
                  >
                    <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                      {categoryLabelMap.get(guide.category) || guide.category}
                    </div>
                    <div
                      className={`text-xs mt-0.5 leading-snug ${
                        isSelected
                          ? "font-bold text-blue-950"
                          : "font-semibold text-slate-800"
                      }`}
                    >
                      {guide.title[lang]}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Right detail pane */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-white">
            {activeGuide ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-200">
                  <div>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide rounded-xs bg-slate-100 text-slate-700 border border-slate-200">
                      <BookOpen className="w-3 h-3" />
                      {categoryLabelMap.get(activeGuide.category) ||
                        activeGuide.category}
                    </span>
                    <h3 className="text-base font-bold text-slate-900 mt-1.5">
                      {activeGuide.title[lang]}
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">
                      {activeGuide.summary[lang]}
                    </p>
                  </div>

                  {activeGuide.routeHref && (
                    <button
                      type="button"
                      onClick={() => navigateTo(activeGuide.routeHref!)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-blue-700 hover:bg-blue-800 text-white rounded-xs cursor-pointer shrink-0"
                    >
                      <span>
                        {activeGuide.routeLabel?.[lang] ||
                          (lang === "hinglish" ? "Page Kholein" : "Open Page")}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Numbered Steps */}
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    {lang === "hinglish"
                      ? "Kya Karna Hai (Step-by-Step):"
                      : "Step-by-Step Instructions:"}
                  </div>
                  <ol className="space-y-2.5">
                    {activeGuide.steps[lang].map((step, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 text-xs sm:text-[13px] text-slate-800 leading-relaxed bg-slate-50/70 border border-slate-200/80 rounded-xs p-2.5"
                      >
                        <span className="w-5 h-5 rounded-full bg-blue-700 text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                          {idx + 1}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                {/* Important Do / Don't Callout */}
                <div
                  className={`p-3 rounded-xs border text-xs flex items-start gap-2.5 ${
                    activeGuide.importantNote.type === "WARNING"
                      ? "bg-amber-50 border-amber-300 text-amber-950"
                      : "bg-emerald-50 border-emerald-300 text-emerald-950"
                  }`}
                >
                  {activeGuide.importantNote.type === "WARNING" ? (
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  ) : (
                    <Lightbulb className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="font-bold uppercase tracking-wide text-[10px] mb-0.5">
                      {activeGuide.importantNote.type === "WARNING"
                        ? lang === "hinglish"
                          ? "Zaroori Dhyan Rakhein (Do / Don't)"
                          : "Important — Do / Don't"
                        : lang === "hinglish"
                        ? "Kaam ki Tip"
                        : "Helpful Tip"}
                    </div>
                    <div className="leading-relaxed">
                      {activeGuide.importantNote[lang]}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-500 py-8 text-center">
                {lang === "hinglish"
                  ? "Left side se koi bhi guide select karein."
                  : "Select any topic from the list to view steps."}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-2 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-[11px] text-slate-500">
          <span>
            {results.length}{" "}
            {lang === "hinglish" ? "guides uplabdh" : "guides shown"} •{" "}
            {lang === "hinglish" ? "Esc se band karein" : "Press Esc to close"}
          </span>
          <span>AM Jewellery ERP</span>
        </div>
      </div>
    </div>
  );
}
