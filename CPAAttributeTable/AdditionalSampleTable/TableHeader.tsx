import React from "react";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";

interface TableHeaderProps {
  isExpanded: boolean;
  totalSamples: number;
  totalErrors: number;
  title: string;
  onTotalSampleChange?: (value: number) => void;
  onTotalErrorChange?: (value: number) => void;
  disabled?: boolean;
}

interface TotalCountInputProps {
  label: string;
  value: number;
  onChange?: (value: number) => void;
  disabled: boolean;
}

function TotalCountInput({ label, value, onChange, disabled }: TotalCountInputProps) {
  const [isFocused, setIsFocused] = React.useState(false);
  const [draft, setDraft] = React.useState<string>(() => String(value));
  const shouldSelectOnClickRef = React.useRef(false);
  const changedSinceMouseDownRef = React.useRef(false);
  const skipBlurCommitRef = React.useRef(false);

  const commitValue = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed === "") {
      onChange?.(0);
      setDraft("0");
      return;
    }
    const parsed = Number(trimmed);
    const clean = Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
    onChange?.(clean);
    setDraft(String(clean));
  };

  return (
    <div className="flex items-center gap-2">
      <span className="text-xs font-semibold text-gray-500 whitespace-nowrap">
        {label}
      </span>
      <input
        type="number"
        min={0}
        step={1}
        value={isFocused ? draft : String(value)}
        disabled={disabled}
        readOnly={disabled}
        onMouseDown={(e) => {
          shouldSelectOnClickRef.current = document.activeElement !== e.currentTarget;
          changedSinceMouseDownRef.current = false;
        }}
        onFocus={(e) => {
          if (disabled) return;
          skipBlurCommitRef.current = false;
          setDraft(String(value));
          setIsFocused(true);
          e.currentTarget.select();
        }}
        onClick={(e) => {
          if (disabled) return;
          if (shouldSelectOnClickRef.current && !changedSinceMouseDownRef.current) {
            e.currentTarget.select();
          }
          shouldSelectOnClickRef.current = false;
          changedSinceMouseDownRef.current = false;
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.blur();
            return;
          }
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            skipBlurCommitRef.current = true;
            setDraft(String(value));
            setIsFocused(false);
            e.currentTarget.blur();
            return;
          }
          if (["e", "E", "+", "-", ".", ","].includes(e.key)) {
            e.preventDefault();
          }
        }}
        onChange={(e) => {
          if (disabled) return;
          changedSinceMouseDownRef.current = true;
          const raw = e.target.value;
          if (raw === "") {
            setDraft("");
            return;
          }
          const parsed = Number(raw);
          if (!Number.isFinite(parsed) || parsed < 0) {
            return;
          }
          const clean = Math.floor(parsed);
          setDraft(String(clean));
        }}
        onBlur={(e) => {
          setIsFocused(false);
          if (disabled) return;
          if (skipBlurCommitRef.current) {
            skipBlurCommitRef.current = false;
            return;
          }
          commitValue(e.currentTarget.value);
        }}
        className={`border rounded text-center text-xs font-bold shadow-2xs pl-2 pr-1 ${
          disabled
            ? "bg-gray-100 text-gray-500 border-gray-200 cursor-not-allowed"
            : "bg-white border-gray-200 text-gray-700 outline-none focus:border-blue-400"
        }`}
        style={{
          width: "56px",
          height: "32px",
          boxSizing: "border-box",
          fontSize: "12px",
          lineHeight: "16px",
        }}
      />
    </div>
  );
}

export default function TableHeader({
  isExpanded,
  totalSamples,
  totalErrors,
  title,
  onTotalSampleChange,
  onTotalErrorChange,
  disabled = false,
}: TableHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between w-full select-none">
      {/* Left Side: Chevron & Title */}
      <div className="flex items-center gap-3">
        <KeyboardArrowDownIcon
          className={`text-gray-500 transition-transform duration-200 ${
            isExpanded ? "transform rotate-0" : "transform -rotate-90"
          }`}
        />
        <span className="text-sm font-bold text-gray-800">
          {title}
        </span>
      </div>

      <div
        className="flex items-center gap-4 mt-2 sm:mt-0"
        onClick={(e) => e.stopPropagation()} 
      >
        <TotalCountInput
          label="Total Samples"
          value={totalSamples}
          onChange={onTotalSampleChange}
          disabled={disabled}
        />

        <TotalCountInput
          label="Total Errors"
          value={totalErrors}
          onChange={onTotalErrorChange}
          disabled={disabled}
        />
      </div>
    </div>
  );
}
