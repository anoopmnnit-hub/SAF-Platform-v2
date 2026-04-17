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

  // ── Styled using standard CSS to avoid Tailwind scaling issues ────────────────
  return (
    <div ref={containerRef} style={{ position: "relative", width: "100%" }}>
      <div
        onClick={() => !disabled && setIsOpen(!isOpen)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: "8px",
          padding: "8px 12px",
          minHeight: "40px",
          background: disabled ? "#f3f4f6" : "#fff",
          border: `1px solid ${isOpen ? "#004488" : "#d1d5db"}`,
          borderRadius: "4px",
          cursor: disabled ? "not-allowed" : "pointer",
          fontSize: "13px",
          transition: "border-color 0.2s",
          boxShadow: isOpen ? "0 0 0 2px rgba(0, 68, 136, 0.1)" : "none",
        }}
      >
        {selected.length === 0 ? (
          <span style={{ color: "#9ca3af" }}>{placeholder}</span>
        ) : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "4px", overflow: "hidden", maxHeight: "24px" }}>
            {selected.slice(0, 2).map((s) => (
              <span
                key={s}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                  padding: "2px 6px",
                  background: "#f3f4f6",
                  color: "#004488",
                  fontSize: "11px",
                  fontWeight: 700,
                  borderRadius: "3px",
                  border: "1px solid #e5e7eb",
                }}
              >
                {s}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleOption(s);
                  }}
                  style={{
                    border: "none",
                    background: "none",
                    padding: 0,
                    cursor: "pointer",
                    color: "#9ca3af",
                    display: "flex",
                    alignItems: "center",
                  }}
                >
                  <svg style={{ width: "10px", height: "10px" }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                    <path d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </span>
            ))}
            {selected.length > 2 && (
              <span style={{ fontSize: "11px", color: "#6b7280", alignSelf: "center", fontWeight: 600 }}>
                +{selected.length - 2} more
              </span>
            )}
          </div>
        )}
        
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", paddingLeft: "8px", borderLeft: "1px solid #e5e7eb" }}>
          <svg 
            style={{ 
              width: "14px", 
              height: "14px", 
              color: "#9ca3af",
              transform: isOpen ? "rotate(180deg)" : "rotate(0deg)",
              transition: "transform 0.2s"
            }} 
            viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
          >
            <path d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </div>

      {isOpen && (
        <div style={{
          position: "absolute",
          top: "100%",
          left: 0,
          right: 0,
          zIndex: 1000,
          marginTop: "4px",
          background: "#fff",
          border: "1px solid #e5e7eb",
          borderRadius: "4px",
          boxShadow: "0 10px 15px -3px rgba(0,0,0,0.1)",
          maxHeight: "240px",
          overflowY: "auto"
        }}>
          {options.length === 0 ? (
            <div style={{ padding: "12px", textAlign: "center", color: "#9ca3af", fontSize: "12px", fontStyle: "italic" }}>
              No options available
            </div>
          ) : (
            <div>
              {options.map((opt) => (
                <div
                  key={opt}
                  onClick={() => toggleOption(opt)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    padding: "8px 12px",
                    cursor: "pointer",
                    fontSize: "13px",
                    background: selected.includes(opt) ? "#eff6ff" : "transparent",
                    color: selected.includes(opt) ? "#004488" : "#374151"
                  }}
                  onMouseEnter={(e) => !selected.includes(opt) && (e.currentTarget.style.background = "#f9fafb")}
                  onMouseLeave={(e) => !selected.includes(opt) && (e.currentTarget.style.background = "transparent")}
                >
                  <input 
                    type="checkbox" 
                    checked={selected.includes(opt)} 
                    readOnly
                    style={{ cursor: "pointer" }}
                  />
                  <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontWeight: 500 }}>
                    {opt}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
