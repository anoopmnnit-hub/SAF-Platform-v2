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
        <div style={{ position: "relative", display: "inline-block" }}>
            {/* Native date input (invisible but clickable) */}
            <input
                ref={inputRef}
                type="date"
                value={value}
                disabled={disabled}
                onChange={(e) => onChange(e.target.value)}
                style={{
                    position: "absolute",
                    inset: 0,
                    opacity: 0,
                    cursor: disabled ? "not-allowed" : "pointer",
                }}
            />

            {/* Visible formatted display */}
            <input
                type="text"
                value={value ? toDisplay(value) : ""}
                placeholder="dd-mm-yyyy"
                disabled={disabled}
                readOnly
                onClick={() => inputRef.current?.showPicker?.()}
                style={{
                    cursor: disabled ? "not-allowed" : "pointer",
                }}
            />
        </div>
    );
}