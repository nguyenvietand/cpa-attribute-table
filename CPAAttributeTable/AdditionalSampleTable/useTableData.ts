"use client";
import { useState, useEffect, useCallback } from "react";
import { SampleRow, Attribute } from "./mockData";
import { arrayMove } from "@dnd-kit/sortable";
import { splitEvidenceValue, joinEvidenceValues } from "./evidenceUtils";
import { setActiveTableContainer, getActiveTableContainer, subscribeActiveTableContainer } from "./activeTableRegistry";
import { processPaste, parseTSV } from "./utils/pasteParser";

export interface SelectionRange {
  start: { rowId: number; colId: string };
  end: { rowId: number; colId: string };
}

const DEFAULT_COLUMN_HEADERS = {
  week: "Sample ID",
  evidence: "Supporting Evidence per Attribute",
  result: "Control Sample Assessment Result (Pass/Fail)",
  comment: "Comment",
};

interface UseTableDataProps {
  initialRows: SampleRow[];
  initialAttributes?: Attribute[];
  initialColumnHeaders?: {
    week: string;
    evidence: string;
    result: string;
    comment: string;
  };
  initialEvidenceOptions?: string[];
  initialTotalSample?: number | null;
  initialTotalError?: number | null;
  containerRef?: React.RefObject<HTMLDivElement | null>;
  disabled?: boolean;
}

export function useTableData({
  initialRows,
  initialAttributes = [],
  initialColumnHeaders = DEFAULT_COLUMN_HEADERS,
  initialEvidenceOptions = [],
  initialTotalSample,
  initialTotalError,
  containerRef,
  disabled = false,
}: UseTableDataProps) {

  const getNextRowId = useCallback((sourceRows: SampleRow[]): number => {
    if (sourceRows.length === 0) return 1;
    const maxId = sourceRows.reduce(
      (max, row) => (Number.isFinite(row.id) && row.id > max ? row.id : max),
      Number.NEGATIVE_INFINITY,
    );
    return Number.isFinite(maxId) ? maxId + 1 : 1;
  }, []);

  const normalizeAttributeLayout = useCallback((sourceAttributes: Attribute[]): Attribute[] => {
    return sourceAttributes.map((attr, idx) => ({
      ...attr,
      name: `Attribute ${idx + 1}`,
      description: attr.description,
      order: idx + 2,
    }));
  }, []);

  const normalizeTotalCount = useCallback((value: number | null | undefined): number | null => {
    if (value === undefined || value === null || !Number.isFinite(value) || value < 0) {
      return null;
    }
    return Math.floor(value);
  }, []);

  const resolveInitialCustomTotal = useCallback(
    (rawTotal: number | null | undefined, defaultTotal: number): number | null => {
      const normalized = normalizeTotalCount(rawTotal);
      if (normalized === null || normalized === defaultTotal) {
        return null;
      }
      return normalized;
    },
    [normalizeTotalCount],
  );

  // expand/collapse state
  const [isExpanded, setIsExpanded] = useState(true);

  // Table rows editable state
  const [rows, setRows] = useState<SampleRow[]>(initialRows);
  const [customTotalSample, setCustomTotalSample] = useState<number | null>(() =>
    resolveInitialCustomTotal(initialTotalSample, initialRows.length),
  );
  const [customTotalError, setCustomTotalError] = useState<number | null>(() =>
    resolveInitialCustomTotal(
      initialTotalError,
      initialRows.filter((row) => row.result === "Fail").length,
    ),
  );

  // Active attributes state
  const [attributes, setAttributes] = useState<Attribute[]>(initialAttributes);
  const [evidenceOptions, setEvidenceOptions] = useState<string[]>(initialEvidenceOptions);

  // Column headers editable state
  const [columnHeaders, setColumnHeaders] = useState(initialColumnHeaders);

  // Dialog open state
  const [isAddRowOpen, setIsAddRowOpen] = useState(false);

  // Copy & Paste dialog open state
  const [isCopyPasteOpen, setIsCopyPasteOpen] = useState(false);

  // Editing row state
  const [editingRow, setEditingRow] = useState<SampleRow | null>(null);

  // Snackbar Toast notification state
  const [snackbar, setSnackbar] = useState<{
    open: boolean;
    message: string;
    severity?: "success" | "error" | "warning" | "info";
  }>({
    open: false,
    message: "",
    severity: "success",
  });

  const [selectionRange, setSelectionRange] = useState<SelectionRange | null>(null);
  const [isSelecting, setIsSelecting] = useState(false);

  // Track the active row clicked by the user for paste override functionality
  const [activeRowId, setActiveRowId] = useState<number | null>(null);
  const [activeColumnId, setActiveColumnId] = useState<string | null>(null);

  // Handlers for modifying values (for interactive feel)
  const handleAttrChange = (
    id: number,
    attributeId: string,
    value: string,
  ) => {
    if (disabled) return;
    setRows(
      rows.map((row) =>
        row.id === id ?
          {
            ...row,
            attributes: {
              ...row.attributes,
              [attributeId]: value,
            },
          }
          : row,
      ),
    );
  };

  const handleResultChange = (id: number, value: "Pass" | "Fail" | "") => {
    if (disabled) return;
    setRows(
      rows.map((row) => (row.id === id ? { ...row, result: value } : row)),
    );
  };

  const handleEvidenceChange = (id: number, value: string) => {
    if (disabled) return;
    setRows(
      rows.map((row) => (row.id === id ? { ...row, evidence: value } : row)),
    );
  };

  const handleWeekChange = (id: number, value: string) => {
    if (disabled) return;
    setRows(rows.map((row) => (row.id === id ? { ...row, week: value } : row)));
  };

  const handleCommentChange = (id: number, value: string) => {
    if (disabled) return;
    setRows(rows.map((row) => (row.id === id ? { ...row, comment: value } : row)));
  };

  // Add row handler
  const handleAddRow = (newRowData: Omit<SampleRow, "id">) => {
    if (disabled) return;
    setRows((prevRows) => [
      ...prevRows,
      {
        id: getNextRowId(prevRows),
        ...newRowData,
      },
    ]);
  };

  // Add multiple rows handler
  const handleImportRows = useCallback((newRowsData: Omit<SampleRow, "id">[]) => {
    if (disabled) return;
    setRows((prevRows) => {
      let nextId = getNextRowId(prevRows);
      const newRows: SampleRow[] = newRowsData.map((row) => ({
        id: nextId++,
        ...row,
      }));
      return [...prevRows, ...newRows];
    });
  }, [getNextRowId, disabled]);

  // Override rows starting from a specific row ID
  const handleOverrideRows = useCallback((
    startRowId: number,
    newRowsData: Omit<SampleRow, "id">[],
  ) => {
    if (disabled) return;
    setRows((prevRows) => {
      const startIndex = prevRows.findIndex((row) => row.id === startRowId);
      if (startIndex === -1) return prevRows;

      const updatedRows = [...prevRows];
      let nextId = getNextRowId(updatedRows);

      newRowsData.forEach((newData, offset) => {
        const targetIndex = startIndex + offset;
        if (targetIndex < updatedRows.length) {
          updatedRows[targetIndex] = {
            id: updatedRows[targetIndex].id,
            week: newData.week,
            evidence: newData.evidence,
            result: newData.result,
            attributes: newData.attributes,
            comment: newData.comment,
          };
        } else {
          updatedRows.push({
            id: nextId++,
            ...newData,
          });
        }
      });

      return updatedRows;
    });
  }, [getNextRowId, disabled]);

  // Direct clipboard paste handler
  const handleDirectPaste = useCallback(
    (text: string) => {
      if (disabled) return;
      const result = processPaste(text, rows, attributes, activeRowId, activeColumnId, evidenceOptions);

      if (result.updatedRows) {
        setRows(result.updatedRows);
      } else if (result.newRowsToImport) {
        if (result.overrideStartRowId !== undefined) {
          handleOverrideRows(result.overrideStartRowId, result.newRowsToImport);
        } else {
          handleImportRows(result.newRowsToImport);
        }
      }

      if (result.message) {
        setSnackbar({
          open: true,
          message: result.message,
          severity: result.severity ?? "success",
        });
      }
    },
    [rows, attributes, activeRowId, activeColumnId, evidenceOptions, handleImportRows, handleOverrideRows, disabled],
  );

  // Toolbar Paste button handler
  const handleToolbarPasteClick = async () => {
    if (disabled) return;
    try {
      const text = await navigator.clipboard.readText();
      handleDirectPaste(text);
    } catch (err) {
      console.error("Failed to read clipboard text", err);
      setSnackbar({
        open: true,
        message: "Could not access clipboard. Please use Ctrl + V to paste.",
        severity: "warning",
      });
    }
  };

  // Set the active table container when the user interacts with this table
  useEffect(() => {
    const container = containerRef?.current;
    if (!container) return;

    const markActive = () => setActiveTableContainer(container);

    container.addEventListener("mousedown", markActive);
    container.addEventListener("focusin", markActive);

    return () => {
      container.removeEventListener("mousedown", markActive);
      container.removeEventListener("focusin", markActive);
      if (getActiveTableContainer() === container) {
        setActiveTableContainer(null);
      }
    };
  }, [containerRef]);

  // Clear selection when another table becomes active
  useEffect(() => {
    const unsubscribe = subscribeActiveTableContainer((activeEl) => {
      const container = containerRef?.current;
      if (!container) return;

      if (activeEl !== container) {
        setSelectionRange(null);
        setActiveRowId(null);
        setActiveColumnId(null);
      }
    });

    return unsubscribe;
  }, [containerRef]);

  // Keyboard shortcut listener for Ctrl + V
  useEffect(() => {
    const handlePasteEvent = (e: ClipboardEvent) => {
      if (disabled) return;
      if (containerRef?.current && getActiveTableContainer() !== containerRef.current) {
        return;
      }

      const activeEl = document.activeElement;
      const isTextInput =
        activeEl &&
        ((activeEl.tagName === "INPUT" &&
          (activeEl as HTMLInputElement).type !== "checkbox" &&
          (activeEl as HTMLInputElement).type !== "radio") ||
          activeEl.tagName === "TEXTAREA" ||
          activeEl.tagName === "SELECT" ||
          activeEl.getAttribute("contenteditable") === "true");

      const text = e.clipboardData?.getData("text/plain") || "";
      if (!text) return;

      if (isTextInput) {
        // When user is typing inside an input or textarea (e.g. ExcelCellEditor, dialogs),
        // let the input handle the paste naturally.
        // If the clipboard content is an Excel-quoted single cell (e.g. "Line 1\r\nLine 2"\r\n),
        // cleanly unwrap the outer quotes and carriage returns before inserting.
        const grid = parseTSV(text);
        if (grid.length === 1 && grid[0].length === 1) {
          const cleanVal = grid[0][0];
          if (text.startsWith('"') && (text.endsWith('"\r\n') || text.endsWith('"\n') || text.endsWith('"'))) {
            e.preventDefault();
            const input = activeEl as HTMLInputElement | HTMLTextAreaElement;
            if (typeof input.selectionStart === "number" && typeof input.selectionEnd === "number") {
              const start = input.selectionStart;
              const end = input.selectionEnd;
              const before = input.value.substring(0, start);
              const after = input.value.substring(end);
              input.value = before + cleanVal + after;
              input.selectionStart = input.selectionEnd = start + cleanVal.length;
              input.dispatchEvent(new Event("input", { bubbles: true }));
              input.dispatchEvent(new Event("change", { bubbles: true }));
            }
          }
        }
        return;
      }

      e.preventDefault();
      if (activeEl instanceof HTMLElement) {
        activeEl.blur();
      }
      handleDirectPaste(text);
    };

    window.addEventListener("paste", handlePasteEvent);
    return () => {
      window.removeEventListener("paste", handlePasteEvent);
    };
  }, [handleDirectPaste, selectionRange, containerRef, disabled]);

  // Add default row handler
  const handleAddDefaultRow = () => {
    if (disabled) return;
    const defaultAttributes: Record<string, string> = {};
    attributes.forEach((attr) => {
      defaultAttributes[attr.id] = "";
    });
    handleAddRow({
      week: "",
      attributes: defaultAttributes,
      evidence: "",
      result: "Pass",
      comment: "",
    });
  };

  // Add multiple default rows handler
  const handleAddDefaultRows = (quantity: number) => {
    if (disabled) return;
    const defaultAttributes: Record<string, string> = {};
    attributes.forEach((attr) => {
      defaultAttributes[attr.id] = "";
    });

    Array.from({ length: quantity }).forEach(() => {
      handleAddRow({
        week: "",
        attributes: defaultAttributes,
        evidence: "",
        result: "Pass",
        comment: "",
      });
    });
  };

  // Save edited row handler
  const handleSaveRow = (updatedRow: SampleRow) => {
    if (disabled) return;
    setRows(
      rows.map((row) => (row.id === updatedRow.id ? updatedRow : row)),
    );
    setEditingRow(null);
  };

  // Delete row handler
  const handleDeleteRow = (id: number) => {
    if (disabled) return;
    setRows(rows.filter((row) => row.id !== id));
  };

  // Delete attribute handler
  const handleDeleteAttribute = (id: string) => {
    if (disabled) return;
    const filteredAttributes = attributes.filter((attr) => attr.id !== id);
    const reindexedAttributes = normalizeAttributeLayout(filteredAttributes);
    setAttributes(reindexedAttributes);
    setRows(
      rows.map((row) => {
        const newAttrs = { ...row.attributes };
        delete newAttrs[id];
        return {
          ...row,
          attributes: newAttrs,
        };
      }),
    );
  };

  // Add attribute directly
  const handleAddAttributeDirect = (targetIndex?: number) => {
    if (disabled) return;
    const newId = `attr_${Date.now()}`;
    const insertIdx = targetIndex !== undefined ? targetIndex : attributes.length;
    const newAttr: Attribute = {
      id: newId,
      name: "",
      columnName: "",
      description: "",
      order: insertIdx + 2,
    };

    const updatedAttributes = [...attributes];
    updatedAttributes.splice(insertIdx, 0, newAttr);

    const reindexedAttributes = normalizeAttributeLayout(updatedAttributes);

    setAttributes(reindexedAttributes);
    setRows(
      rows.map((row) => ({
        ...row,
        attributes: {
          ...row.attributes,
          [newId]: "",
        },
      })),
    );
  };

  // Update attribute inline
  const handleUpdateAttribute = (id: string, updatedFields: Partial<Attribute>) => {
    if (disabled) return;
    setAttributes(
      attributes.map((attr) =>
        attr.id === id ? { ...attr, ...updatedFields } : attr,
      ),
    );
  };

  // Reorder attributes list
  const handleReorderAttributes = (activeId: string, overId: string) => {
    if (disabled) return;
    setAttributes((prev) => {
      const oldIndex = prev.findIndex((attr) => attr.id === activeId);
      const newIndex = prev.findIndex((attr) => attr.id === overId);
      if (oldIndex === -1 || newIndex === -1) return prev;

      const newAttributes = arrayMove(prev, oldIndex, newIndex);

      return normalizeAttributeLayout(newAttributes);
    });
  };

  // Update column header inline
  const handleUpdateColumnHeader = (
    key: "week" | "evidence" | "result" | "comment",
    value: string,
  ) => {
    if (disabled) return;
    setColumnHeaders((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  // Reset handler to restore state to mock defaults
  const handleReset = (callback?: () => void) => {
    if (disabled) return;
    setRows(initialRows);
    setAttributes(normalizeAttributeLayout(initialAttributes));
    setColumnHeaders(initialColumnHeaders);
    setCustomTotalSample(resolveInitialCustomTotal(initialTotalSample, initialRows.length));
    setCustomTotalError(
      resolveInitialCustomTotal(
        initialTotalError,
        initialRows.filter((row) => row.result === "Fail").length,
      ),
    );
    if (callback) {
      callback();
    }
  };

  // Delete / clear selected cell(s) or range
  const handleDeleteCells = useCallback(
    (
      range?: SelectionRange | null,
      actRowId?: number | null,
      actColId?: string | null
    ) => {
      if (disabled) return;

      const currentRange =
        range !== undefined ? range : selectionRange;
      const currentRowId =
        actRowId !== undefined ? actRowId : activeRowId;
      const currentColId =
        actColId !== undefined ? actColId : activeColumnId;

      const targetRange: SelectionRange | null =
        currentRange ??
        (currentRowId !== null && currentColId !== null
          ? {
              start: { rowId: currentRowId, colId: currentColId },
              end: { rowId: currentRowId, colId: currentColId },
            }
          : null);

      if (!targetRange) return;

      const { start, end } = targetRange;
      const startRowIdx = rows.findIndex((r) => r.id === start.rowId);
      const endRowIdx = rows.findIndex((r) => r.id === end.rowId);
      if (startRowIdx === -1 || endRowIdx === -1) return;

      const minRow = Math.min(startRowIdx, endRowIdx);
      const maxRow = Math.max(startRowIdx, endRowIdx);

      const allColumns = [
        "order",
        "week",
        ...attributes.map((a) => a.id),
        "evidence",
        "result",
        "comment",
      ];

      const startColIdx = allColumns.indexOf(start.colId);
      const endColIdx = allColumns.indexOf(end.colId);
      if (startColIdx === -1 || endColIdx === -1) return;

      const minCol = Math.min(startColIdx, endColIdx);
      const maxCol = Math.max(startColIdx, endColIdx);

      // Collect target colIds excluding "order" (Order is read-only)
      const targetCols = allColumns.slice(minCol, maxCol + 1).filter((c) => c !== "order");
      if (targetCols.length === 0) return;

      const targetRowIds = new Set<number>();
      for (let i = minRow; i <= maxRow; i++) {
        targetRowIds.add(rows[i].id);
      }

      setRows((prevRows) =>
        prevRows.map((row) => {
          if (!targetRowIds.has(row.id)) return row;

          const updatedRow = { ...row };
          let updatedAttrs: Record<string, string> | null = null;

          targetCols.forEach((colId) => {
            if (colId === "week") {
              updatedRow.week = "";
            } else if (colId === "evidence") {
              updatedRow.evidence = "";
            } else if (colId === "result") {
              updatedRow.result = "Pass";
            } else if (colId === "comment") {
              updatedRow.comment = "";
            } else {
              // Dynamic attribute
              if (!updatedAttrs) {
                updatedAttrs = { ...updatedRow.attributes };
              }
              updatedAttrs[colId] = "";
            }
          });

          if (updatedAttrs) {
            updatedRow.attributes = updatedAttrs;
          }

          return updatedRow;
        })
      );
    },
    [disabled, selectionRange, activeRowId, activeColumnId, rows, attributes]
  );

  // Paste a value into a range of rows for the selected attributes
  const handlePasteToRange = (
    fromRow: number,
    toRow: number,
    columnIds: string[],
    pasteContent: string,
  ) => {
    if (disabled) return;
    if (columnIds.length === 0) {
      setSnackbar({
        open: true,
        message: "Please select at least one column.",
        severity: "warning",
      });
      return;
    }

    const start = Math.min(fromRow, toRow);
    const end = Math.max(fromRow, toRow);

    setRows((prevRows) =>
      prevRows.map((row, idx) => {
        const rowNumber = idx + 1;
        if (rowNumber < start || rowNumber > end) return row;

        const updatedRow: SampleRow = {
          ...row,
          attributes: { ...row.attributes },
        };

        columnIds.forEach((colId) => {
          if (colId === "week") {
            updatedRow.week = pasteContent;
          } else if (colId === "evidence") {
            const pastedValues = splitEvidenceValue(pasteContent);
            const matchedValues: string[] = [];
            pastedValues.forEach((pv) => {
              const matchedOption = evidenceOptions.find(
                (opt) => opt.toLowerCase() === pv.toLowerCase(),
              );
              if (matchedOption && !matchedValues.includes(matchedOption)) {
                matchedValues.push(matchedOption);
              }
            });
            if (matchedValues.length > 0) {
              updatedRow.evidence = joinEvidenceValues(matchedValues);
            }
          } else if (colId === "result") {
            if (/^pass$/i.test(pasteContent)) {
              updatedRow.result = "Pass";
            } else if (/^fail$/i.test(pasteContent)) {
              updatedRow.result = "Fail";
            }
          } else if (colId === "comment") {
            updatedRow.comment = pasteContent;
          } else {
            // attribute column
            let cleanVal = pasteContent;
            if (/^pass$/i.test(pasteContent)) cleanVal = "Pass";
            else if (/^fail$/i.test(pasteContent)) cleanVal = "Fail";
            updatedRow.attributes[colId] = cleanVal;
          }
        });

        return updatedRow;
      }),
    );

    setSnackbar({
      open: true,
      message: `Successfully pasted value into row ${start} to ${end}!`,
      severity: "success",
    });
  };

  // Sync logic when component mounts or initial props changes
  useEffect(() => {
    setRows(initialRows);
    setAttributes(normalizeAttributeLayout(initialAttributes));
    setColumnHeaders(initialColumnHeaders);
    setCustomTotalSample(resolveInitialCustomTotal(initialTotalSample, initialRows.length));
    setCustomTotalError(
      resolveInitialCustomTotal(
        initialTotalError,
        initialRows.filter((row) => row.result === "Fail").length,
      ),
    );
  }, [
    initialRows,
    initialAttributes,
    initialColumnHeaders,
    initialTotalSample,
    initialTotalError,
    normalizeAttributeLayout,
    resolveInitialCustomTotal,
  ]);

  useEffect(() => {
    setEvidenceOptions(initialEvidenceOptions);
  }, [initialEvidenceOptions]);

  const defaultTotalSamples = rows.length;
  const defaultTotalErrors = rows.filter((row) => row.result === "Fail").length;

  // Auto-release manual override back to Auto mode whenever table counts match
  useEffect(() => {
    if (customTotalSample !== null && customTotalSample === defaultTotalSamples) {
      setCustomTotalSample(null);
    }
  }, [customTotalSample, defaultTotalSamples]);

  useEffect(() => {
    if (customTotalError !== null && customTotalError === defaultTotalErrors) {
      setCustomTotalError(null);
    }
  }, [customTotalError, defaultTotalErrors]);

  const handleTotalSampleChange = useCallback(
    (value: number) => {
      const normalized = normalizeTotalCount(value) ?? 0;
      setCustomTotalSample(normalized === defaultTotalSamples ? null : normalized);
    },
    [normalizeTotalCount, defaultTotalSamples],
  );

  const handleTotalErrorChange = useCallback(
    (value: number) => {
      const normalized = normalizeTotalCount(value) ?? 0;
      setCustomTotalError(normalized === defaultTotalErrors ? null : normalized);
    },
    [normalizeTotalCount, defaultTotalErrors],
  );

  const totalSamples = customTotalSample ?? defaultTotalSamples;
  const totalErrors = customTotalError ?? defaultTotalErrors;

  return {
    isExpanded,
    setIsExpanded,
    rows,
    setRows,
    attributes,
    evidenceOptions,
    columnHeaders,
    isAddRowOpen,
    setIsAddRowOpen,
    isCopyPasteOpen,
    setIsCopyPasteOpen,
    editingRow,
    setEditingRow,
    totalSamples,
    setCustomTotalSample: handleTotalSampleChange,
    totalErrors,
    setCustomTotalError: handleTotalErrorChange,
    snackbar,
    setSnackbar,
    activeRowId,
    setActiveRowId,
    activeColumnId,
    setActiveColumnId,
    handleAttrChange,
    handleResultChange,
    handleEvidenceChange,
    handleWeekChange,
    handleCommentChange,
    handleAddRow,
    handleImportRows,
    handleOverrideRows,
    handleAddDefaultRow,
    handleAddDefaultRows,
    handleSaveRow,
    handleDeleteRow,
    handleDeleteAttribute,
    handleAddAttributeDirect,
    handleUpdateAttribute,
    handleReorderAttributes,
    handlePasteToRange,
    handleDeleteCells,
    handleUpdateColumnHeader,
    handleToolbarPasteClick,
    selectionRange,
    setSelectionRange,
    isSelecting,
    setIsSelecting,
    handleReset,
  };
}