import React, { useState, useRef, useEffect, useMemo } from "react";
import { Search, MapPin, Briefcase, ArrowRight, Sparkles } from "lucide-react";
import { JobFilterState, JobTypeOption } from "./JobTypes";
import { getRoleSuggestions } from "@/lib/jobs/roleSuggestions";

interface SearchBarProps {
  filters: JobFilterState;
  onFilterChange: (updates: Partial<JobFilterState>) => void;
  onSearchSubmit: () => void;
}

export default function SearchBar({
  filters,
  onFilterChange,
  onSearchSubmit,
}: SearchBarProps) {
  const [isSuggestionsOpen, setIsSuggestionsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const suggestions = useMemo(
    () => getRoleSuggestions(filters.searchQuery, 7),
    [filters.searchQuery]
  );

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsSuggestionsOpen(false);
        setHighlightedIndex(-1);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, []);

  const handleSelectSuggestion = (title: string) => {
    onFilterChange({ searchQuery: title });
    setIsSuggestionsOpen(false);
    setHighlightedIndex(-1);
  };

  const handleQueryKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isSuggestionsOpen || suggestions.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === "Escape") {
      setIsSuggestionsOpen(false);
      setHighlightedIndex(-1);
    } else if (e.key === "Enter" && highlightedIndex >= 0) {
      e.preventDefault();
      handleSelectSuggestion(suggestions[highlightedIndex].title);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsSuggestionsOpen(false);
    setHighlightedIndex(-1);
    onSearchSubmit();
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="p-3 sm:p-4 mb-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs"
    >
      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 sm:gap-3 items-center">
        {/* Search Query Input with Role Autocomplete Suggestions */}
        <div ref={wrapperRef} className="md:col-span-4 relative flex items-center">
          <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 pointer-events-none z-10" />
          <input
            id="job-search-query"
            name="searchQuery"
            role="combobox"
            aria-label="Job title, skills, or company"
            aria-autocomplete="list"
            aria-controls="role-suggestions-listbox"
            aria-expanded={isSuggestionsOpen && suggestions.length > 0}
            autoComplete="off"
            type="text"
            value={filters.searchQuery}
            onFocus={() => setIsSuggestionsOpen(true)}
            onBlur={(e) => {
              if (!wrapperRef.current?.contains(e.relatedTarget as Node)) {
                setIsSuggestionsOpen(false);
                setHighlightedIndex(-1);
              }
            }}
            onChange={(e) => {
              onFilterChange({ searchQuery: e.target.value });
              setIsSuggestionsOpen(true);
              setHighlightedIndex(-1);
            }}
            onKeyDown={handleQueryKeyDown}
            placeholder="Job title, skills, or company (e.g. software)"
            className="w-full pl-10 pr-3.5 py-2.5 text-xs sm:text-sm bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 transition"
          />

          {isSuggestionsOpen && suggestions.length > 0 && (
            <div
              id="role-suggestions-listbox"
              role="listbox"
              aria-label="Suggested job roles"
              className="absolute left-0 right-0 top-full mt-1.5 z-40 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden"
            >
              <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1.5">
                <Sparkles className="w-3 h-3 text-indigo-500" />
                <span>Related Role Suggestions</span>
              </div>
              <ul className="max-h-60 overflow-y-auto py-1">
                {suggestions.map((item, idx) => {
                  const isHighlighted = idx === highlightedIndex;
                  return (
                    <li key={item.title} role="option" aria-selected={isHighlighted}>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectSuggestion(item.title);
                        }}
                        className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-2 text-xs sm:text-sm transition cursor-pointer ${
                          isHighlighted
                            ? "bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-200"
                            : "text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80"
                        }`}
                      >
                        <span className="font-medium truncate">{item.title}</span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0">
                          {item.category}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        {/* Location Input */}
        <div className="md:col-span-3 relative flex items-center">
          <MapPin className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 pointer-events-none" />
          <input
            id="job-search-location"
            name="location"
            aria-label="City, state, or Remote"
            type="text"
            value={filters.location}
            onFocus={() => {
              setIsSuggestionsOpen(false);
              setHighlightedIndex(-1);
            }}
            onChange={(e) => onFilterChange({ location: e.target.value })}
            placeholder="City, state, or 'Remote'"
            className="w-full pl-10 pr-3.5 py-2.5 text-xs sm:text-sm bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 transition"
          />
        </div>

        {/* Job Type Select */}
        <div className="md:col-span-3 relative flex items-center">
          <Briefcase className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 pointer-events-none" />
          <select
            id="job-search-type"
            name="jobType"
            aria-label="Job Type"
            value={filters.jobType}
            onFocus={() => {
              setIsSuggestionsOpen(false);
              setHighlightedIndex(-1);
            }}
            onChange={(e) => onFilterChange({ jobType: e.target.value as JobTypeOption })}
            className="w-full pl-10 pr-8 py-2.5 text-xs sm:text-sm bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 transition appearance-none cursor-pointer"
          >
            <option value="All Types">All Job Types</option>
            <option value="Full-time">Full-time</option>
            <option value="Part-time">Part-time</option>
            <option value="Contract">Contract</option>
            <option value="Internship">Internship</option>
          </select>
          <div className="absolute right-3.5 pointer-events-none text-slate-400 dark:text-slate-500 text-xs">
            ▼
          </div>
        </div>

        {/* Search Submit Button */}
        <div className="md:col-span-2">
          <button
            type="submit"
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 text-white shadow-md shadow-indigo-500/20 active:scale-[0.98] transition cursor-pointer"
          >
            <span>Search Jobs</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </form>
  );
}
