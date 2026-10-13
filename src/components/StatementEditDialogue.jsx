import React, { useEffect, useState } from "react";

import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Button,
  ButtonGroup,
  TextField,
  FormGroup,
  FormHelperText,
  IconButton,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import { v4 as uuidv4 } from "uuid";

import {
  getBestString,
} from "../Utils";

function StatementEditDialogue({
  languages,
  currentTaxon,
  currentCharacter,
  currentStatements,
  setCurrentStatements,
  setStatementValue,
  setStatements,
  deleteStatements,
}) {
  const language = languages[0];
  const isNumerical = currentCharacter?.type === "numerical";

  // Local state for numerical inputs - only synced to parent on Save
  // Each row is one range: { id, min, max, frequency }, with min and max as typed text
  const [ranges, setRanges] = useState([]);

  // Initialize local numerical values when dialog opens
  const hasStatements = currentStatements.length > 0;
  useEffect(() => {
    if (isNumerical && hasStatements) {
      setRanges(
        currentStatements.map((fact) => {
          const value = fact.value;
          return {
            id: fact.id,
            min: Array.isArray(value) && value[0] != null ? String(value[0]) : "",
            max: Array.isArray(value) && value[1] != null ? String(value[1]) : "",
            frequency: fact.frequency ?? 1,
          };
        })
      );
    }
  }, [isNumerical, hasStatements]); // eslint-disable-line react-hooks/exhaustive-deps
  // Only run on open (hasStatements change), not on currentStatements content changes

  const handleRangeChange = (rangeId, field, value) => {
    setRanges((prev) =>
      prev.map((r) => (r.id === rangeId ? { ...r, [field]: value } : r))
    );
  };

  const addRange = () => {
    setRanges((prev) =>
      prev.concat([
        {
          id: "statement:" + uuidv4().replaceAll("-", ""),
          min: "",
          max: "",
          frequency: 1,
        },
      ])
    );
  };

  const removeRange = (rangeId) => {
    setRanges((prev) => prev.filter((r) => r.id !== rangeId));
  };

  const parse = (text) => {
    const cleaned = String(text).trim().replace(",", ".");
    if (cleaned === "") return null;
    return /^-?(\d+\.?\d*|\.\d+)$/.test(cleaned) ? parseFloat(cleaned) : NaN;
  };

  // A single value may be given in only one of the fields; it then counts for both
  const toRange = (r) => {
    let min = parse(r.min);
    let max = parse(r.max);
    if (min === null) min = max;
    if (max === null) max = min;
    return [min, max];
  };

  const rangeError = (r) => {
    const [min, max] = toRange(r);
    if (min === null) return "Fill in at least one value, or remove this range.";
    if (isNaN(min) || isNaN(max)) return "Only numbers, e.g. 12.5";
    if (min > max) return "The first value has to be the lowest.";
    if (
      (typeof currentCharacter.min === "number" && min < currentCharacter.min) ||
      (typeof currentCharacter.max === "number" && max > currentCharacter.max)
    ) {
      return `Outside the possible values of this character (${currentCharacter.min}–${currentCharacter.max}). Change the range, or the possible values under "Characters".`;
    }
    return "";
  };

  const rangesValid = ranges.length > 0 && ranges.every((r) => !rangeError(r));

  const handleSave = () => {
    if (isNumerical) {
      if (!rangesValid) return;
      const base = currentStatements[0];
      // the frequencies of one taxon add up to at most 1: several ranges that are not "never"
      // share equally
      const positive = ranges.filter((r) => r.frequency > 0).length;
      const share = positive > 1 ? Math.floor(10000 / positive) / 10000 : 1;
      setStatements(
        ranges.map((r) => ({
          id: r.id,
          taxon: base.taxon,
          character: base.character,
          value: toRange(r),
          frequency: r.frequency > 0 ? share : 0,
        }))
      );
    } else {
      setStatements();
    }
  };

  const unit = isNumerical && currentCharacter.unit
    ? getBestString(currentCharacter.unit, languages)
    : "";

  if (!currentStatements.length) {
    return null;
  }

  return (
    <Dialog open={true}>
      <DialogTitle>Set statement</DialogTitle>
      <DialogContent>
        <DialogContentText>
          {isNumerical
            ? "Specify the range(s) of values for this taxon"
            : "Specify the character for this taxon"}
        </DialogContentText>

        <p>
          <b>Taxon:</b>&nbsp;
          {currentTaxon.scientificName || currentTaxon.label?.[language]}
        </p>

        <p>
          <b>Character:</b>&nbsp;
          {getBestString(currentCharacter.title, languages)}
          {unit && (
            <span style={{ color: "#666" }}>
              {" "}({unit})
            </span>
          )}
        </p>

        {isNumerical ? (
          // Numerical character input - uses local state, no parent rerenders
          <div style={{ marginTop: "16px" }}>
            {ranges.map((r) => {
              const error = rangeError(r);
              return (
                <div key={r.id} style={{ marginBottom: "16px" }}>
                  <FormGroup row style={{ gap: "8px", alignItems: "center" }}>
                    <TextField
                      label="From"
                      value={r.min}
                      onChange={(e) => handleRangeChange(r.id, "min", e.target.value)}
                      error={!!error}
                      style={{ width: "110px" }}
                      slotProps={{ htmlInput: { inputMode: "decimal" } }}
                    />
                    <span>–</span>
                    <TextField
                      label="To"
                      value={r.max}
                      onChange={(e) => handleRangeChange(r.id, "max", e.target.value)}
                      error={!!error}
                      style={{ width: "110px" }}
                      slotProps={{ htmlInput: { inputMode: "decimal" } }}
                    />
                    {unit && <span style={{ color: "#666" }}>{unit}</span>}
                    <ButtonGroup size="small" style={{ marginLeft: "8px" }}>
                      <Button
                        variant={r.frequency === 1 ? "contained" : "outlined"}
                        color="success"
                        onClick={() => handleRangeChange(r.id, "frequency", 1)}
                      >
                        Always
                      </Button>
                      <Button
                        variant={
                          r.frequency !== 1 && r.frequency > 0
                            ? "contained"
                            : "outlined"
                        }
                        color="warning"
                        onClick={() => handleRangeChange(r.id, "frequency", 0.5)}
                      >
                        In some cases
                      </Button>
                      <Button
                        variant={r.frequency === 0 ? "contained" : "outlined"}
                        color="error"
                        onClick={() => handleRangeChange(r.id, "frequency", 0)}
                      >
                        Never
                      </Button>
                    </ButtonGroup>
                    {ranges.length > 1 && (
                      <IconButton
                        aria-label="remove range"
                        onClick={() => removeRange(r.id)}
                      >
                        <DeleteIcon />
                      </IconButton>
                    )}
                  </FormGroup>
                  {error && (
                    <FormHelperText error>{error}</FormHelperText>
                  )}
                </div>
              );
            })}
            <Button startIcon={<AddIcon />} onClick={addRange}>
              Add another range
            </Button>
            <p style={{ fontSize: "12px", color: "#666", marginTop: "8px" }}>
              For a single value, fill in only one field.
              {currentCharacter.min != null && currentCharacter.max != null && (
                <>
                  {" "}Possible values: {currentCharacter.min}–{currentCharacter.max}
                  {unit && ` ${unit}`}.
                </>
              )}
              {" "}"Always" means the taxon always falls within the range,
              "In some cases" that it can, and "Never" that it never does. Users
              of the key are only shown this taxon when their value fits.
              Several ranges that are not "Never" share the taxon equally, so
              they are saved as "In some cases".
            </p>
          </div>
        ) : (
          // Categorical character input (original)
          <div style={{ flexGrow: "1" }}>
            {currentStatements.map((fact) => (
              <div
                key={fact.id}
                style={{ flexGrow: "1" }}
                className="sideBySide"
              >
                <div>
                  {getBestString(
                    currentCharacter["states"].find(
                      (x) => x.id === fact.value
                    )["title"], languages
                  )}
                </div>
                <ButtonGroup
                  size="small"
                  aria-label="outlined primary button group"
                >
                  <Button
                    variant={fact.frequency === 1 ? "contained" : "outlined"}
                    color="success"
                    onClick={(e) => setStatementValue("frequency", fact, 1)}
                  >
                    Always
                  </Button>
                  <Button
                    variant={
                      fact.frequency !== 1 && fact.frequency > 0
                        ? "contained"
                        : "outlined"
                    }
                    color="warning"
                    onClick={(e) => setStatementValue("frequency", fact, 0.5)}
                  >
                    In some cases
                  </Button>
                  <Button
                    variant={fact.frequency === 0 ? "contained" : "outlined"}
                    color="error"
                    onClick={(e) => setStatementValue("frequency", fact, 0)}
                  >
                    Never
                  </Button>
                </ButtonGroup>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
      <DialogActions>
        <Button
          onClick={() => {
            setCurrentStatements([]);
          }}
        >
          Cancel
        </Button>
        <Button
          onClick={() => {
            deleteStatements();
          }}
        >
          Delete
        </Button>
        <Button
          onClick={handleSave}
          disabled={isNumerical && !rangesValid}
        >
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export default StatementEditDialogue;
