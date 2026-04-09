import { useRef } from "react";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function toDisplay(iso: string): string {
    if (!iso) return "";
    const [y, m, d] = iso.split("-");
    return `${d}-${MONTHS[parseInt(m, 10) - 1]}-${y}`;
}

interface Props {
    value: string;           // YYYY-MM-DD or ""
    onChange: (v: string) => void;
    disabled?: boolean;
}

export default function SmartDateInput({ value, onChange, disabled }: Props) {
    const inputRef = useRef<HTMLInputElement>(null);

    return (
        <div
            style={{ position: "relative", display: "block", width: "100%" }}
            onClick={() => inputRef.current?.showPicker?.()}
        >
            {/* Native date input (invisible but functional) */}
            <input
                ref={inputRef}
                type="date"
                value={value}
                disabled={disabled}
                onChange={(e) => onChange(e.target.value)}
                style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    opacity: 0,
                    cursor: disabled ? "not-allowed" : "pointer",
                    zIndex: 1,
                }}
            />

            {/* Visible formatted display */}
            <input
                type="text"
                value={value ? toDisplay(value) : ""}
                placeholder="dd-mm-yyyy"
                disabled={disabled}
                readOnly
                style={{
                    width: "100%",
                    cursor: disabled ? "not-allowed" : "pointer",
                    background: "white",
                    padding: "8px 12px",
                    borderRadius: "4px",
                    border: "1px solid #d1d5db",
                    fontSize: "14px",
                }}
            />
        </div>
    );
}