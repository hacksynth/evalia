"use client";

import { Check, ChevronDown } from "lucide-react";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

export interface SelectOption<T extends string | number> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
}

interface SelectProps<T extends string | number> {
  value: T;
  options: ReadonlyArray<SelectOption<T>>;
  onChange: (value: T) => void;
  id?: string;
  disabled?: boolean;
  placeholder?: ReactNode;
  /** Extra classes for the trigger (e.g. width, `select-sm`, `font-mono`). */
  className?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}

const MENU_MAX_HEIGHT = 280;
const MENU_GAP = 4;

/**
 * Geist-styled select (DESIGN.md: 6px hairline trigger, floating 12px popover).
 * Replaces native <select> so the open menu matches the design language too.
 */
export function Select<T extends string | number>({
  value,
  options,
  onChange,
  id,
  disabled,
  placeholder,
  className,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: SelectProps<T>) {
  const autoId = useId();
  const listId = `${id ?? autoId}-listbox`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const typeahead = useRef({ text: "", at: 0 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({});

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const place = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - MENU_GAP - 8;
    const above = rect.top - MENU_GAP - 8;
    const flip = below < Math.min(MENU_MAX_HEIGHT, 160) && above > below;
    setMenuStyle({
      position: "fixed",
      left: rect.left,
      minWidth: rect.width,
      maxWidth: Math.max(rect.width, Math.min(420, window.innerWidth - rect.left - 8)),
      maxHeight: Math.min(MENU_MAX_HEIGHT, flip ? above : below),
      ...(flip
        ? { bottom: window.innerHeight - rect.top + MENU_GAP }
        : { top: rect.bottom + MENU_GAP }),
    });
  }, []);

  const close = useCallback((focusTrigger = true) => {
    setOpen(false);
    if (focusTrigger) triggerRef.current?.focus();
  }, []);

  const openMenu = () => {
    if (disabled) return;
    place();
    setActive(selectedIndex >= 0 ? selectedIndex : nextEnabled(-1, 1));
    setOpen(true);
  };

  const commit = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    if (option.value !== value) onChange(option.value);
    close();
  };

  const nextEnabled = (from: number, step: 1 | -1): number => {
    for (let i = from + step; i >= 0 && i < options.length; i += step) {
      if (!options[i]?.disabled) return i;
    }
    return from;
  };

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const onMove = () => place();
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      close(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, close]);

  useEffect(() => {
    if (!open || active < 0) return;
    menuRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const onTypeahead = (key: string) => {
    const now = Date.now();
    const state = typeahead.current;
    state.text = now - state.at > 600 ? key : state.text + key;
    state.at = now;
    const needle = state.text.toLowerCase();
    const start = open ? active : selectedIndex;
    for (let n = 1; n <= options.length; n++) {
      const i = (start + n + options.length) % options.length;
      const option = options[i];
      const text = typeof option?.label === "string" ? option.label : String(option?.value ?? "");
      if (option && !option.disabled && text.toLowerCase().startsWith(needle)) {
        if (open) setActive(i);
        else if (option.value !== value) onChange(option.value);
        return;
      }
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    switch (e.key) {
      case "ArrowDown":
      case "ArrowUp": {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        if (!open) openMenu();
        else setActive((i) => nextEnabled(i, step));
        return;
      }
      case "Home":
      case "End":
        if (!open) return;
        e.preventDefault();
        setActive(e.key === "Home" ? nextEnabled(-1, 1) : nextEnabled(options.length, -1));
        return;
      case "Enter":
      case " ":
        e.preventDefault();
        if (open) commit(active);
        else openMenu();
        return;
      case "Escape":
        if (open) {
          e.preventDefault();
          close();
        }
        return;
      case "Tab":
        if (open) close(false);
        return;
      default:
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) onTypeahead(e.key);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        disabled={disabled}
        data-state={open ? "open" : "closed"}
        className={`select select-trigger${className ? ` ${className}` : ""}`}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onKeyDown}
      >
        <span className={`select-value${selected ? "" : " select-placeholder"}`}>
          {selected ? selected.label : (placeholder ?? "")}
        </span>
        <ChevronDown aria-hidden="true" className="select-chevron" size={16} />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={listId}
            role="listbox"
            tabIndex={-1}
            className="select-menu"
            style={menuStyle}
          >
            {options.map((option, index) => {
              const isSelected = index === selectedIndex;
              return (
                <div
                  key={String(option.value)}
                  id={`${listId}-${index}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={isSelected}
                  aria-disabled={option.disabled || undefined}
                  data-index={index}
                  data-active={index === active || undefined}
                  data-selected={isSelected || undefined}
                  className="select-option"
                  onPointerEnter={() => !option.disabled && setActive(index)}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => commit(index)}
                  onKeyDown={() => undefined}
                >
                  <span className="select-option-label">{option.label}</span>
                  {isSelected && <Check aria-hidden="true" className="select-check" size={14} />}
                </div>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
