import React, { useState, useCallback, useMemo, memo } from "react";
import { DragDropContext, Droppable, Draggable } from "@hello-pangea/dnd";

import ImageSelector from "./ImageSelector";
import States from "./States";
import { v4 as uuidv4 } from "uuid";
import AddIcon from "@mui/icons-material/Add";

import AddPhotoAlternateIcon from "@mui/icons-material/AddPhotoAlternate";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import SearchIcon from "@mui/icons-material/Search";
import DeleteIcon from "@mui/icons-material/Delete";
import DragIndicatorIcon from "@mui/icons-material/DragIndicator";

import {
  CardContent,
  IconButton,
  Avatar,
  Alert,
  Accordion,
  AccordionSummary,
  FormGroup,
  FormControlLabel,
  Switch,
  InputAdornment,
  Fab,
  TextField,
  FormControl,
  AlertTitle,
  AccordionDetails,
  FormLabel,
  Select,
  MenuItem,
  FormHelperText,
  ListSubheader,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Button,
} from "@mui/material";
import {
  search,
  getBestString,
  getImgSrc,
  reorder,
  getDraggableItemStyle,
  getMultipleLanguageInputs,
  deepClone,
  numericalDefaults,
  getNumericalCharacterProblems,
} from "../Utils";

// a logical premise comparing a numerical character with a whole number, e.g. "character:abc>5"
// (the schema only allows lowercase letters, digits, "_", ":" and the operators, so no decimals)
const numericalPremisePattern = /^(character:[a-z0-9_]+)(<=|>=|<|>|=)(\d+)$/;

const premiseOperators = [
  { value: ">", label: "is more than" },
  { value: ">=", label: "is at least" },
  { value: "<", label: "is less than" },
  { value: "<=", label: "is at most" },
  { value: "=", label: "is exactly" },
];

// a number field that keeps what the user types (e.g. "1." or "-") until it is a number
function NumberField({ value, onChange, label, error, helperText, min }) {
  const [text, setText] = useState(value ?? "");
  const [lastValue, setLastValue] = useState(value);

  if (value !== lastValue) {
    setLastValue(value);
    if (parseFloat(String(text).replace(",", ".")) !== value) {
      setText(value ?? "");
    }
  }

  return (
    <TextField
      label={label}
      value={text}
      error={error}
      helperText={helperText}
      onChange={(e) => {
        setText(e.target.value);
        const cleaned = e.target.value.trim().replace(",", ".");
        if (cleaned === "") {
          onChange(undefined);
        } else if (/^-?(\d+\.?\d*|\.\d+)$/.test(cleaned)) {
          onChange(parseFloat(cleaned));
        }
      }}
      style={{ width: "180px" }}
      slotProps={{ htmlInput: { inputMode: "decimal", min } }}
    />
  );
}

function Characters({ clavis, newImage, replaceItem, deleteItem }) {
  const languages = clavis["language"];
  const mediaElements = clavis["mediaElements"];
  let characters = clavis["characters"];

  const [addingImageTo, setAddingImageTo] = useState(false);
  const [filtered, setFiltered] = useState(characters);
  const [newItem, setNewItem] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [searchString, setSearchString] = useState("");
  const [expandedItem, setExpandedItem] = useState(false);
  const [typeSwitch, setTypeSwitch] = useState(false);

  const replaceAndFilter = useCallback((item, type) => {
    let result = replaceItem(item, type);

    if (
      Array.isArray(result) &&
      result.length &&
      result[0]["id"].split(":")[0] === "character"
    ) {
      setFiltered(search(result, searchString));
    } else if ("$schema" in item || ("characters" in item && "statements" in item)) {
      setFiltered(search(item.characters, searchString));
    }
  }, [replaceItem, searchString]);

  const toggleExpansion = useCallback((itemId) => {
    setExpandedItem((prev) => (itemId !== prev ? itemId : false));
  }, []);

  const createCharacter = useCallback(() => {
    const id = "character:" + uuidv4().replaceAll("-", "");
    setNewItem({
      id: id,
      title: {},
      states: [],
    });
    setExpandedItem(id);
  }, []);

  const remove = useCallback((item) => {
    replaceAndFilter(deleteItem(item), "characters");
  }, [replaceAndFilter, deleteItem]);

  // Adds an (existing) image to an item by referring to its id. Generic enough for copy-paste
  const addImage = useCallback((imageId) => {
    if (imageId !== false) {
      addingImageTo["media"] = imageId;
      replaceAndFilter(addingImageTo);
    }
    setAddingImageTo(false);
  }, [addingImageTo, replaceAndFilter]);

  // Sets or adds the value of a field in the character. Can have a language and/or an external service
  const setValue = useCallback((field, item, l, value, service) => {
    setNewItem(false);

    if (l) {
      if (typeof item[field] === "string") {
        // a plain string counts for every language, so keep it for the others
        item[field] = Object.fromEntries(languages.map((x) => [x, item[field]]));
      } else if (!item[field] || typeof item[field] !== "object") {
        item[field] = {};
      }
      if (!!service) {
        item[field][l] = {
          serviceId: service,
          externalId: value,
        };
      } else {
        item[field][l] = value;
      }
    } else {
      if (!!service) {
        item[field] = {
          serviceId: service,
          externalId: value,
        };
      } else {
        item[field] = value;
      }
    }
    replaceAndFilter(item);
  }, [replaceAndFilter, languages]);

  // Switches a character between categorical and numerical. Statements for it no longer fit
  // and are removed, as are logical requirements of other characters that refer to it.
  const switchType = useCallback((character, toNumerical) => {
    let c = deepClone(clavis);
    let char = c.characters.find((x) => x.id === character.id) || deepClone(character);
    const stateIds = (char.states || []).map((st) => st.id);

    if (toNumerical) {
      delete char.states;
      char.type = "numerical";
      Object.entries(numericalDefaults).forEach(([key, value]) => {
        if (char[key] === undefined) {
          char[key] = deepClone(value);
        }
      });
    } else {
      delete char.type;
      delete char.min;
      delete char.max;
      delete char.stepSize;
      delete char.unit;
      char.states = [];
    }

    if (!c.characters.find((x) => x.id === char.id)) {
      c.characters.push(char);
      setNewItem(false);
    } else {
      c.characters = c.characters.map((x) => (x.id === char.id ? char : x));
    }

    c.statements = c.statements.filter((st) => st.character !== char.id);
    c.characters.forEach((other) => {
      if (
        other.logicalPremise &&
        typeof other.logicalPremise === "string" &&
        (stateIds.some((id) => other.logicalPremise.includes(id)) ||
          other.logicalPremise.includes(char.id))
      ) {
        delete other.logicalPremise;
      }
    });

    replaceAndFilter(c);
    setTypeSwitch(false);
  }, [clavis, replaceAndFilter]);

  const requestTypeSwitch = useCallback((character, toNumerical) => {
    const statementCount = clavis.statements.filter(
      (st) => st.character === character.id
    ).length;
    if (statementCount) {
      setTypeSwitch({ character, toNumerical, statementCount });
    } else {
      switchType(character, toNumerical);
    }
  }, [clavis.statements, switchType]);

  const onDragEnd = useCallback((result) => {
    // dropped outside the list
    if (!result.destination) {
      return;
    }

    const items = reorder(
      characters,
      result.source.index,
      result.destination.index
    );

    replaceAndFilter(items);
  }, [characters, replaceAndFilter]);

  // Memoize the logical requirement options to avoid recalculating on every render
  const logicalRequirementOptions = useMemo(() => {
    const options = [];
    characters.forEach((char) => {
      // Numerical characters are compared with a number instead of a state
      if (char.type === "numerical") {
        options.push({
          characterId: char.id,
          numerical: true,
          label:
            getBestString(char.title, languages) +
            (char.unit && getBestString(char.unit, languages)
              ? " (" + getBestString(char.unit, languages) + ")"
              : ""),
        });
        return;
      }
      if (!char.states) return;
      char.states.forEach((state) => {
        options.push({
          characterId: char.id,
          stateId: state.id,
          label: getBestString(char.title, languages) + " - " + getBestString(state.title, languages),
        });
      });
    });
    return options;
  }, [characters, languages]);

  const renderPremise = (character) => {
    const premise = character["logicalPremise"];
    const numericalMatch =
      typeof premise === "string" && premise.match(numericalPremisePattern);
    const options = logicalRequirementOptions.filter(
      (opt) => opt.characterId !== character.id
    );
    const stateOptions = options.filter((opt) => !opt.numerical);
    const numericalOptions = options.filter((opt) => opt.numerical);
    const isKnown =
      !premise ||
      !!numericalMatch ||
      stateOptions.some((opt) => opt.stateId === premise);

    let selected = false;
    if (numericalMatch) {
      selected = "numerical|" + numericalMatch[1];
    } else if (premise) {
      selected = premise;
    }

    const setPremise = (value) =>
      setValue("logicalPremise", character, false, value || undefined);

    const numericalCharacter =
      numericalMatch && characters.find((c) => c.id === numericalMatch[1]);

    return (
      <>
        <Select
          fullWidth
          sx={{ m: 0, marginY: "5px" }}
          id="taxon-parent"
          value={selected}
          onChange={(e) => {
            const value = e.target.value;
            if (typeof value === "string" && value.startsWith("numerical|")) {
              const id = value.split("|")[1];
              const target = characters.find((c) => c.id === id);
              const threshold = Math.max(
                0,
                Math.round(
                  typeof target?.min === "number" && typeof target?.max === "number"
                    ? (target.min + target.max) / 2
                    : 0
                )
              );
              setPremise(id + ">" + threshold);
            } else {
              setPremise(value);
            }
          }}
        >
          <MenuItem value={false}>None</MenuItem>
          {!isKnown && (
            <MenuItem value={premise}>Custom: {premise}</MenuItem>
          )}
          {!!stateOptions.length && <ListSubheader>A state has to be true</ListSubheader>}
          {stateOptions.map((opt) => (
            <MenuItem key={opt.stateId} value={opt.stateId}>
              {opt.label}
            </MenuItem>
          ))}
          {!!numericalOptions.length && (
            <ListSubheader>A numerical value has to meet a condition</ListSubheader>
          )}
          {numericalOptions.map((opt) => (
            <MenuItem
              key={opt.characterId}
              value={"numerical|" + opt.characterId}
            >
              {opt.label}
            </MenuItem>
          ))}
        </Select>
        {numericalMatch && (
          <FormGroup row style={{ gap: "16px", alignItems: "center", marginTop: "8px" }}>
            <Select
              value={numericalMatch[2]}
              onChange={(e) =>
                setPremise(numericalMatch[1] + e.target.value + numericalMatch[3])
              }
            >
              {premiseOperators.map((op) => (
                <MenuItem key={op.value} value={op.value}>
                  {op.label}
                </MenuItem>
              ))}
            </Select>
            <TextField
              type="number"
              value={numericalMatch[3]}
              onChange={(e) => {
                const digits = e.target.value.replace(/[^0-9]/g, "");
                if (digits !== "") {
                  setPremise(numericalMatch[1] + numericalMatch[2] + parseInt(digits, 10));
                }
              }}
              style={{ width: "140px" }}
              slotProps={{ htmlInput: { min: 0, step: 1 } }}
            />
            {numericalCharacter && numericalCharacter.unit && (
              <span>{getBestString(numericalCharacter.unit, languages)}</span>
            )}
          </FormGroup>
        )}
        <FormHelperText>
          {numericalMatch
            ? "This character is only asked once the answer for the chosen character meets this condition, or once all remaining taxa do. The Clavis format only allows whole numbers of 0 and up here."
            : "A state that has to be true, or a numerical condition that has to be met, before this character can be asked about."}
        </FormHelperText>
      </>
    );
  };

  const renderCharacter = (character, index) => {
    let media = "";

    if (character["media"]) {
      let mediaElement = mediaElements.filter(
        (m) => m["id"] === character["media"]
      )[0];
      media = (
        <Avatar
          onClick={() => {
            setAddingImageTo(character);
          }}
          sx={{ width: 64, height: 64 }}
          src={getImgSrc(mediaElement, 64, 64)}
        />
      );
    } else {
      media = (
        <div>
          <IconButton
            sx={{ width: 64, height: 64 }}
            aria-label="add image"
            onClick={() => {
              setAddingImageTo(character);
            }}
          >
            <AddPhotoAlternateIcon sx={{ fontSize: 42 }} />
          </IconButton>
        </div>
      );
    }

    return (
      <Draggable key={character.id} draggableId={character.id} index={index}>
        {(provided, snapshot) => (
          <div
            ref={provided.innerRef}
            {...provided.draggableProps}
            style={getDraggableItemStyle(
              snapshot.isDragging,
              provided.draggableProps.style
            )}
          >
            <Accordion
              expanded={expandedItem === character.id}
              onChange={() => toggleExpansion(character.id)}
            >
              <AccordionSummary
                {...provided.dragHandleProps}
                expandIcon={<ExpandMoreIcon />}
                style={{ backgroundColor: "#455a6433" }}
              >
                <h3>
                  <IconButton>
                    <DragIndicatorIcon />
                  </IconButton>{" "}
                  {getBestString(character["title"], languages)}
                </h3>
              </AccordionSummary>
              <AccordionDetails className="sideBySide">
                {/* Only render content when expanded for performance */}
                {expandedItem === character.id && (
                  <>
                    {media}
                    <FormControl component="fieldset" variant="standard" fullWidth>
                      <CardContent>
                        <FormControl
                          component="fieldset"
                          variant="standard"
                          fullWidth
                        >
                          <FormLabel component="legend">Title</FormLabel>
                          <FormGroup>
                            {getMultipleLanguageInputs({
                              item: character,
                              field: "title",
                              placeholder: "E.g. 'Color of the wings'",
                              languages: languages,
                              required: true,
                              handleChange: setValue,
                            })}
                          </FormGroup>
                        </FormControl>

                        <FormControl
                          component="fieldset"
                          variant="standard"
                          fullWidth
                        >
                          <FormLabel component="legend">Description</FormLabel>
                          <FormGroup>
                            {getMultipleLanguageInputs({
                              item: character,
                              field: "description",
                              placeholder: "Optional short further explanation",
                              languages: languages,
                              required: false,
                              handleChange: setValue,
                            })}
                          </FormGroup>
                        </FormControl>

                        <FormControl
                          component="fieldset"
                          variant="standard"
                          fullWidth
                        >
                          <FormLabel component="legend">Description ID</FormLabel>
                          <FormGroup>
                            {getMultipleLanguageInputs({
                              item: character,
                              field: "descriptionUrl",
                              placeholder: "The ID of a page at NBIC",
                              languages: languages,
                              required: false,
                              handleChange: setValue,
                            })}
                          </FormGroup>
                        </FormControl>
                      </CardContent>

                      <CardContent>
                        <FormControl
                          component="fieldset"
                          variant="standard"
                          fullWidth
                        >
                          <FormGroup>
                            <FormControlLabel
                              control={
                                <Switch
                                  id={character.id + "_numerical"}
                                  key={character.id + "_numerical"}
                                  onChange={(e) =>
                                    requestTypeSwitch(character, e.target.checked)
                                  }
                                  checked={character.type === "numerical"}
                                />
                              }
                              label="Numerical character"
                            />
                          </FormGroup>
                          <FormHelperText>
                            Whether this character is measured or counted (e.g. a length, a weight or a number of spots) instead of having categorical states.
                          </FormHelperText>
                        </FormControl>
                      </CardContent>

                      {character.type === "numerical" ? (
                        <CardContent>
                          <FormControl
                            component="fieldset"
                            variant="standard"
                            fullWidth
                          >
                            <FormLabel component="legend">Possible values</FormLabel>
                            <FormGroup row style={{ gap: "16px", marginTop: "8px" }}>
                              <NumberField
                                label="Lowest possible"
                                value={character.min}
                                error={
                                  typeof character.min !== "number" ||
                                  character.min >= character.max
                                }
                                onChange={(v) => setValue("min", character, false, v)}
                              />
                              <NumberField
                                label="Highest possible"
                                value={character.max}
                                error={
                                  typeof character.max !== "number" ||
                                  character.min >= character.max
                                }
                                onChange={(v) => setValue("max", character, false, v)}
                              />
                              <NumberField
                                label="Step size"
                                value={character.stepSize}
                                error={
                                  typeof character.stepSize !== "number" ||
                                  character.stepSize <= 0
                                }
                                onChange={(v) =>
                                  setValue("stepSize", character, false, v)
                                }
                              />
                            </FormGroup>
                            <FormHelperText>
                              The range users can answer within, and how precisely
                              (e.g. step size 1 for whole numbers, 0.1 for one
                              decimal). Users of the key are told when their answer
                              falls outside this range.
                            </FormHelperText>
                          </FormControl>

                          <FormControl
                            component="fieldset"
                            variant="standard"
                            fullWidth
                            style={{ marginTop: "16px" }}
                          >
                            <FormLabel component="legend">Unit</FormLabel>
                            <FormGroup>
                              {getMultipleLanguageInputs({
                                item: character,
                                field: "unit",
                                placeholder: "E.g. 'mm', 'g', 'spots' or 'legs'",
                                languages: languages,
                                required: true,
                                handleChange: setValue,
                              })}
                            </FormGroup>
                            <FormHelperText>
                              The unit of measurement, or what is counted, in each
                              language.
                            </FormHelperText>
                          </FormControl>
                          {getNumericalCharacterProblems(character, languages)
                            .length > 0 && (
                            <Alert severity="warning" style={{ marginTop: "16px" }}>
                              <AlertTitle>Not complete yet</AlertTitle>
                              {getNumericalCharacterProblems(
                                character,
                                languages
                              ).map((problem) => (
                                <div key={problem}>{problem}</div>
                              ))}
                            </Alert>
                          )}
                        </CardContent>
                      ) : (
                        <CardContent>
                          <States
                            clavis={clavis}
                            character={character}
                            newImage={newImage}
                            replaceItem={replaceAndFilter}
                            deleteItem={deleteItem}
                            mediaElements={mediaElements}
                          />
                        </CardContent>
                      )}
                      <CardContent>
                        <FormLabel component="legend">
                          Logical requirement
                        </FormLabel>
                        {renderPremise(character)}
                      </CardContent>
                      {character.type !== "numerical" && (
                        <CardContent>
                          <FormControl
                            component="fieldset"
                            variant="standard"
                            fullWidth
                          >
                            <FormGroup>
                              <FormControlLabel
                                control={
                                  <Switch
                                    id={character.id + "_nonexclusive"}
                                    key={character.id + "_nonexclusive"}
                                    onChange={(e) => {
                                      setValue(
                                        "type",
                                        character,
                                        false,
                                        e.target.checked ? "non-exclusive" : undefined
                                      );
                                    }}
                                    checked={character.type === "non-exclusive"}
                                  />
                                }
                                label="Non-exclusive"
                              />
                            </FormGroup>
                            <FormHelperText>
                              Whether multiple states can be true simultaneously for
                              this character.
                            </FormHelperText>
                          </FormControl>
                        </CardContent>
                      )}

                      <CardContent>
                        <IconButton
                          aria-label="delete"
                          color={removing === character ? "error" : "default"}
                          onClick={() => {
                            if (removing === character) {
                              remove(character);
                            } else {
                              setRemoving(character);
                            }
                          }}
                          variant="contained"
                          style={{ float: "right" }}
                        >
                          <DeleteIcon />
                          {removing === character ? "Are you sure?" : ""}
                        </IconButton>
                      </CardContent>
                    </FormControl>
                  </>
                )}
              </AccordionDetails>
            </Accordion>
          </div>
        )}
      </Draggable>
    );
  };

  return (
    <div>
      <h1 className="bp4-heading">Characters</h1>

      <Alert severity="info">
        <AlertTitle>About characters</AlertTitle>
        Characters are properties that can be tied to taxa. They can be either
        categorical (with discrete states like "Red", "Green", "Black") or
        numerical (with a range like "10-20 mm"). For categorical characters,
        states are the possible answers. For numerical characters, you can
        define a valid range with min/max values, step size, and unit.
      </Alert>

      {!!languages.length && !!characters.length && (
        <TextField
          sx={{ m: 0, marginY: "5px" }}
          fullWidth
          key={"taxon-query"}
          id={"taxon-query"}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon />
              </InputAdornment>
            ),
          }}
          placeholder="Search by characters and states"
          onChange={(e) => {
            setSearchString(e.target.value);
            setFiltered(search(characters, e.target.value));
          }}
        />
      )}

      {!languages.length && (
        <Alert severity="error">
          Choose a main language first under "General information".
        </Alert>
      )}

      {!!languages.length && !characters.length && (
        <p>No characters yet, click below to add some.</p>
      )}

      {!!languages.length && !!characters.length && !filtered.length && (
        <p>No characters match the search string.</p>
      )}

      <DragDropContext onDragEnd={onDragEnd}>
        <Droppable droppableId="droppable">
          {(provided, snapshot) => (
            <div {...provided.droppableProps} ref={provided.innerRef}>
              {!!filtered &&
                filtered
                  .concat(newItem ? [newItem] : [])
                  .map((char, index) => renderCharacter(char, index))}
              {provided.placeholder}
            </div>
          )}
        </Droppable>
      </DragDropContext>

      {!!languages.length && (
        <>
          <Fab
            color="primary"
            aria-label="add character"
            onClick={createCharacter}
          >
            <AddIcon />
          </Fab>
        </>
      )}

      {!!addingImageTo && (
        <ImageSelector callback={addImage} newImage={newImage} />
      )}

      {!!typeSwitch && (
        <Dialog open={true} onClose={() => setTypeSwitch(false)}>
          <DialogTitle>
            {typeSwitch.toNumerical
              ? "Make this character numerical?"
              : "Make this character categorical?"}
          </DialogTitle>
          <DialogContent>
            <DialogContentText>
              {typeSwitch.toNumerical
                ? "Its states are removed, together with the "
                : "Its numerical settings are removed, together with the "}
              {typeSwitch.statementCount} statement
              {typeSwitch.statementCount === 1 ? "" : "s"} about it for the taxa.
              Logical requirements of other characters that refer to it are
              removed too. This cannot be undone.
            </DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setTypeSwitch(false)}>Cancel</Button>
            <Button
              color="error"
              onClick={() =>
                switchType(typeSwitch.character, typeSwitch.toNumerical)
              }
            >
              Remove and switch
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </div>
  );
}

export default memo(Characters);
