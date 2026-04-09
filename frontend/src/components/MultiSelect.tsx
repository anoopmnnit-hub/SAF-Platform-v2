import { useState, useRef, useEffect } from "react";

interface Props {
  options: string[];
  selected: string[];
  onChange: (selected: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
}

export default function MultiSelect({ options, selected, onChange, placeholder = "Select...", disabled }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const toggleOption = (option: string) => {
    if (disabled) return;
    const newSelected = selected.includes(option)
      ? selected.filter((s) => s !== option)
      : [...selected, option];
    onChange(newSelected);
  };

  return (
    <div ref={containerRef} className="relative w-full group">
      <div
        onClick={() => !disabled && setIsOpen(!isOpen)}
        className={`
          flex flex-wrap items-center gap-2 p-3.5 rounded-2xl border-2 transition-all duration-200 min-h-[56px] cursor-pointer
          ${disabled ? "bg-gray-50 border-gray-100 cursor-not-allowed" : "bg-white border-gray-100 hover:border-indigo-200 focus-within:border-indigo-500"}
          ${isOpen ? "ring-4 ring-indigo-50 border-indigo-200 shadow-sm" : ""}
        `}
      >
        {selected.length === 0 ? (
          <span className="text-gray-400 font-medium px-1">{placeholder}</span>
        ) : (
          <div className="flex flex-wrap gap-2">
            {selected.map((s) => (
              <span
                key={s}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 text-sm font-bold border border-indigo-100 animate-in zoom-in-95 duration-200"
              >
                {s}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleOption(s);
                  }}
                  className="hover:text-indigo-900 transition-colors"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </span>
            ))}
          </div>
        )}
        
        <div className="ml-auto pointer-events-none text-gray-400 mr-1">
          <svg className={`h-5 w-5 transition-transform duration-300 ${isOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </div>

      {isOpen && (
        <div className="absolute top-full left-0 right-0 z-50 mt-3 p-2 bg-white rounded-2xl border border-gray-100 shadow-2xl animate-in slide-in-from-top-2 duration-200 max-h-72 overflow-y-auto overflow-x-hidden scrollbar-hide">
          {options.length === 0 ? (
            <div className="p-4 text-center text-gray-400 text-sm italic">No options available</div>
          ) : (
            <div className="grid grid-cols-1 gap-1">
              {options.map((opt) => (
                <div
                  key={opt}
                  onClick={() => toggleOption(opt)}
                  className={`
                    flex items-center justify-between px-4 py-3 rounded-xl cursor-pointer transition-all duration-150 text-sm font-medium
                    ${selected.includes(opt) 
                      ? "bg-indigo-50/50 text-indigo-700" 
                      : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"}
                  `}
                >
                  <span className="truncate">{opt}</span>
                  {selected.includes(opt) && (
                    <svg className="h-5 w-5 text-indigo-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                    </svg>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
