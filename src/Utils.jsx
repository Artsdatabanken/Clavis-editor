import React from "react";
import { TextField, InputAdornment, IconButton } from "@mui/material";
import CheckIcon from "@mui/icons-material/Check";
import { v4 as uuidv4 } from "uuid";

export const languageNames = {
  en: "English",
  nb: "Norsk bokmål",
  nn: "Nynorsk",
  se: "Sámegiella",
  da: "Dansk",
  de: "Deutsch",
  is: "Íslenska",
  fi: "Suomi",
  nl: "Nederlands",
  sv: "Svenska",
};

// "YYYY-MM-DD HH:mm:ss" in local time — sv-SE's locale format happens to match.
export const nowString = () =>
  new Date().toLocaleString("sv-SE").replace("T", " ");

export const reorder = (list, startIndex, endIndex) => {
  const result = Array.from(list);
  const [removed] = result.splice(startIndex, 1);
  result.splice(endIndex, 0, removed);
  return result;
};

export const getDraggableItemStyle = (isDragging, draggableStyle) => ({
  userSelect: "none",
  marginBottom: 4,
  ...draggableStyle,
});

export const taxonNames = [
  "kingdom",
  "phylum",
  "subphylum",
  "class",
  "order",
  "family",
  "genus",
  "species",
  "subspecies",
];

export const getImgSrc = (mediaElement, width, height) => {
  if (!mediaElement) {
    return "";
  }

  if (mediaElement["mediaElement"]["file"]["file"]) {
    return mediaElement["mediaElement"]["file"]["file"];
  }

  if (
    mediaElement["mediaElement"]["file"]["url"] &&
    mediaElement["mediaElement"]["file"]["url"]["externalId"]
  ) {
    return (
      "https://www.artsdatabanken.no/Media/" +
      mediaElement["mediaElement"]["file"]["url"]["externalId"] +
      "?mode=" +
      parseInt(width) +
      "x" +
      parseInt(height)
    );
  }

  if (
    mediaElement["mediaElement"]["file"]["url"] &&
    mediaElement["mediaElement"]["file"]["url"].includes("/")
  ) {
    return mediaElement["mediaElement"]["file"]["url"];
  }
  return "";
};

export const getBestString = (ob, languages = []) => {
  if (typeof ob === "string") {
    return ob;
  }

  for (let i = 0; i < languages.length; i++) {
    let language = languages[i];
    if (!!ob && ob[language]) {
      return ob[language];
    }
  }

  return "";
};

export const flattenTaxa = (
  taxa,
  level = " ",
  as_list = false,
  ancestry = [],
  parent,
  skip = []
) => {
  let returning = [];
  taxa.forEach((taxon) => {
    if (skip.includes(taxon["id"])) {
      return;
    }
    let t = deepClone(taxon);

    if (!t.scientificName && parent) {
      t.scientificName = parent.scientificName;
      if (!t.label) {
        t.label = "";
      }
    }

    if (!t.externalReference && parent) {
      t.externalReference = parent.externalReference;
    }

    if (!t.media && parent) {
      t.media = parent.media;
    }

    if (!t.descriptionUrl && parent) {
      t.descriptionUrl = parent.descriptionUrl;
    }

    t["children"] = undefined;
    if (!as_list) {
      t["level"] = level;
    }

    if (!as_list || !taxon["children"] || taxon["children"].length === 0) {
      if (as_list) {
        t["ancestry"] = [...ancestry, taxon["id"]];
      }
      returning.push(t);
    }

    if (taxon["children"] && taxon["children"].length) {
      returning = [
        ...returning,
        ...flattenTaxa(
          taxon["children"],
          ("│ " + level).replaceAll("│  ", "└─ "),
          as_list,
          [...ancestry, taxon["id"]],
          t,
          skip
        ),
      ];
    }
  });
  return returning;
};

export const getTaxon = (taxa, taxonId) => {
  for (let index = 0; index < taxa.length; index++) {
    const taxon = taxa[index];
    if (taxon["id"] === taxonId) {
      return taxon;
    }
    if (taxon["children"] && taxon["children"].length) {
      const childTaxon = getTaxon(taxon["children"], taxonId);
      if (childTaxon) {
        return childTaxon;
      }
    }
  }
  return undefined;
};

export const cleanClavis = (clavis) => {
  let cleaningLog = cleanStatements(clavis);
  let warings = cleaningLog.warnings;
  clavis["statements"] = cleaningLog.statements;

  cleaningLog = cleanCharacters(clavis);
  clavis["characters"] = cleaningLog.characters;

  // Clean media elements: deduplicate and remove unused
  cleaningLog = cleanMediaElements(clavis);
  clavis = cleaningLog.clavis;
  warings = [...warings, ...cleaningLog.warnings];

  return { clavis, warings };
};

const cleanMediaElements = (clavis) => {
  console.log("Cleaning media elements...");

  let warnings = [];

  if (!clavis.mediaElements || clavis.mediaElements.length === 0) {
    console.log("... no media elements to clean");
    return { clavis, warnings };
  }

  // Step 1: Find and merge duplicate media elements (same file content)
  // Build a map of file content to first media element ID
  const contentToFirstId = new Map();
  const idReplacements = new Map();
  const duplicateIds = new Set();

  for (const mediaElement of clavis.mediaElements) {
    // Get the file content as a comparable string
    const fileContent = JSON.stringify(mediaElement.mediaElement?.file || {});

    if (contentToFirstId.has(fileContent)) {
      // This is a duplicate - map this ID to the first occurrence's ID
      const firstId = contentToFirstId.get(fileContent);
      idReplacements.set(mediaElement.id, firstId);
      duplicateIds.add(mediaElement.id);
      console.log(`Duplicate media element found: ${mediaElement.id} -> ${firstId}`);
    } else {
      // First occurrence of this content
      contentToFirstId.set(fileContent, mediaElement.id);
    }
  }

  // Step 2: Replace all references to duplicate IDs with the first occurrence
  if (idReplacements.size > 0) {
    let clavisJson = JSON.stringify(clavis);

    for (const [oldId, newId] of idReplacements) {
      // Replace all occurrences of the old ID with the new ID
      // Use a regex to match the exact ID string (with quotes for JSON context)
      const regex = new RegExp(escapeRegExp(`"${oldId}"`), 'g');
      clavisJson = clavisJson.replace(regex, `"${newId}"`);
    }

    clavis = JSON.parse(clavisJson);
    console.log(`Replaced ${idReplacements.size} duplicate media element references`);

    // Step 2b: Remove duplicate media elements from the array
    // After replacement, duplicates now have the same ID as the first occurrence
    // Keep only the first occurrence of each ID
    const seenIds = new Set();
    clavis.mediaElements = clavis.mediaElements.filter((me) => {
      if (seenIds.has(me.id)) {
        return false;
      }
      seenIds.add(me.id);
      return true;
    });
    console.log(`Removed ${duplicateIds.size} duplicate media element definitions`);
  }

  // Step 3: Remove unused media elements
  // Convert to JSON string and count occurrences of each media element ID
  const clavisJson = JSON.stringify(clavis);
  const unusedIds = [];

  for (const mediaElement of clavis.mediaElements) {
    const id = mediaElement.id;
    // Count occurrences of this ID in the JSON
    // Use a regex to find all occurrences
    const regex = new RegExp(escapeRegExp(`"${id}"`), 'g');
    const matches = clavisJson.match(regex);
    const count = matches ? matches.length : 0;

    // If only 1 occurrence, it's only defined in mediaElements but never referenced
    if (count <= 1) {
      unusedIds.push(id);
      console.log(`Unused media element: ${id}`);
    }
  }

  // Remove unused media elements
  if (unusedIds.length > 0) {
    clavis.mediaElements = clavis.mediaElements.filter(
      (me) => !unusedIds.includes(me.id)
    );
    console.log(`Removed ${unusedIds.length} unused media elements`);
  }

  console.log("... done");

  return { clavis, warnings };
};

// Helper function to escape special regex characters
const escapeRegExp = (string) => {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

const cleanCharacters = (clavis) => {
  console.log("Cleaning characters...");

  let characters = clavis["characters"];

  for (let i = 0; i < characters.length; i++) {
    let character = characters[i];
    if (character.description) {
      if (
        Object.entries(character.description).filter(
          ([key, value]) => value !== ""
        ).length === 0
      ) {
        characters[i].description = undefined;
      }
    }
  }

  console.log("... done");

  return {
    characters: characters,
  };
};

const cleanStatements = (clavis) => {
  console.log("Cleaning statements...");

  let warnings = [];

  const findState = (characterId, stateId) => {
    let character = clavis["characters"].find((c) => c.id === characterId);
    if (!character) return false;

    // numerical characters have no states, their statements hold a [min, max] range instead
    if (isNumericalCharacter(character)) {
      return isValidRange(stateId);
    }

    let state = (character["states"] || []).find((s) => s.id === stateId);
    if (!state) return false;

    return true;
  };

  const valueKey = (value) =>
    Array.isArray(value) ? JSON.stringify(value) : value;

  let statements = clavis["statements"];

  for (let i = 0; i < statements.length; i++) {
    let statement = statements[i];

    // add a new ID to each statement
    statement.id = "statement:" + uuidv4().replaceAll("-", "");
    statements[i] = statement;

    // remove any statements that don't have a frequency
    if (!statement.hasOwnProperty("frequency")) {
      statements.splice(i, 1);
      // console.log("Removed statement " + i + ": no frequency");
      i--;
      continue;
    }

    // store numerical ranges as [lowest, highest]
    if (isValidRange(statement["value"])) {
      statement["value"] = sortRange(statement["value"]);
    }

    // remove any statements that refer to non-existent characters or states, or have incomplete ranges
    if (!findState(statement["character"], statement["value"])) {
      if (Array.isArray(statement["value"])) {
        let taxon = getTaxon(clavis.taxa, statement["taxon"]);
        let character = clavis.characters.find(
          (c) => c.id === statement["character"]
        );
        if (taxon && character) {
          warnings.push(
            "Warning: removed an incomplete numerical range for " +
              printTaxonName(taxon, clavis.language[0]) +
              ' for "' +
              getBestString(character.title, clavis.language) +
              '".'
          );
        }
      }
      statements.splice(i, 1);
      statements.splice(i, 1);
      // console.log("Removed statement " + i + ": no such state");
      i--;
      continue;
    }

    // remove any statements that refer to non-existent taxa
    if (!getTaxon(clavis.taxa, statements[i]["taxon"])) {
      statements.splice(i, 1);
      // console.log("Removed statement " + i + ": no such taxon");
      i--;
      continue;
    }

    // remove any duplicate statements
    for (let j = i + 1; j < statements.length; j++) {
      if (
        valueKey(statements[j]["value"]) === valueKey(statement["value"]) &&
        statements[j]["character"] === statement["character"] &&
        statements[j]["taxon"] === statement["taxon"]
      ) {
        if (statements[j]["frequency"] !== statement["frequency"]) {
          let taxon = getTaxon(clavis.taxa, statement["taxon"]);
          console.log(
            "Warning: removing last added  out of two statements for " +
              taxon.scientificName +
              " with different frequencies"
          );
          let character = clavis.characters.find(
            (c) => c.id === statement["character"]
          );
          let state = isNumericalCharacter(character)
            ? { title: { nb: getNumericalDisplay(statement["value"]) } }
            : character.states.find((s) => s.id === statement["value"]);

          console.log("Character: " + character.title?.nb);
          console.log("State: " + state.title?.nb);
          console.log("Keeping frequency: " + statements[j]["frequency"]);
          console.log("Removing frequency: " + statement["frequency"]);

          warnings.push(
            "Warning: " +
              taxon.scientificName +
              ' had conflicting statements for "' +
              character.title?.nb +
              '": "' +
              state.title?.nb +
              '". It is now set to the following, check if this is correct:'
          );

          warnings.push(getStatementIcon(statements[j]["frequency"]));

          statements.splice(i, 1);
          i--;
          j--;
        } else {
          console.log("Removed statement " + j + ": duplicate");
          statements.splice(j, 1);
          j--;
        }
      }
    }
  }

  console.log("... done");

  return {
    statements: statements,
    warnings: warnings,
  };
};

export const getMultipleLanguageInputs = (props) => {
  return props.languages.map((l) => {
    props.language = l;
    return getLanguageInput(props);
  });
};

const getLanguageInput = (props) => {
  let endAdornment, startAdornment;
  let language = props.language;
  if (props.doneCallback) {
    endAdornment = (
      <InputAdornment position="end">
        <IconButton onClick={props.doneCallback}>
          <CheckIcon />
        </IconButton>
      </InputAdornment>
    );
  }

  if (language) {
    startAdornment = (
      <InputAdornment position="start">
        <img
          alt={languageNames[language]}
          style={{ width: "25px" }}
          src={"./flags/" + language + ".svg"}
        />
      </InputAdornment>
    );
  }

  let value = "";

  if (
    !!props.item &&
    typeof props.item === "object" &&
    language in props.item
  ) {
    value = props.item[language];
  } else if (
    !!props.item &&
    typeof props.item[props.field] === "object" &&
    language in props.item[props.field] &&
    typeof props.item[props.field][language] === "object" &&
    "serviceId" in props.item[props.field][language]
  ) {
    value = props.item[props.field][language]["externalId"];
  } else if (
    !!props.item &&
    typeof props.item[props.field] === "object" &&
    language in props.item[props.field]
  ) {
    value = props.item[props.field][language];
  } else if (props.item === undefined) {
    props.item = {
      id: "new",
    };
  }

  return (
    <TextField
      sx={{ m: 1 }}
      fullWidth
      label={props.required ? "Required" : ""}
      InputProps={{
        endAdornment: endAdornment,
        startAdornment: startAdornment,
      }}
      key={props.item["id"] + "-" + props.field + "-" + language}
      id={"key-" + props.field + "-" + language}
      placeholder={props.placeholder}
      onChange={(e) => {
        props.handleChange(
          props.field,
          props.item,
          language,
          e.target.value,
          props.service
        );
      }}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === "Escape") && props.doneCallback) {
          props.doneCallback({});
        }
      }}
      value={value}
    />
  );
};

export const search = (items, value) => {
  if (!value) {
    return items;
  } else {
    return items.filter(
      (i) => JSON.stringify(i).toLowerCase().indexOf(value.toLowerCase()) > -1
    );
  }
};

export const deepClone = (item) => {
  if (!item) {
    return item;
  }
  // structuredClone is faster than JSON.parse(JSON.stringify())
  // and handles more data types correctly
  return structuredClone(item);
};

// Per taxon and character the frequencies add up to at most 1 (Clavis): a user observes one value
// on one specimen. So "always" leaves no room for anything else, and the states marked "in some
// cases" share equally, as the editor has no way to say which of them is more common.
const shareFrequencies = (statements, statementId, frequency, character) => {
  const changed = statements.find((s) => s.id === statementId);
  if (!changed) return statements;
  const group = statements.filter(
    (s) => s.character === character.id && s.taxon === changed.taxon
  );
  if (frequency === 1) {
    group.forEach((s) => {
      if (s.id !== statementId && s.frequency > 0) s.frequency = 0;
    });
  } else if (frequency > 0 && frequency < 1) {
    // "in some cases" next to an "always": that one can no longer be always
    group.forEach((s) => {
      if (s.frequency === 1) s.frequency = 0.5;
    });
  }
  const some = group.filter((s) => s.frequency > 0 && s.frequency < 1);
  if (some.length >= 2) {
    const share = Math.floor(10000 / some.length) / 10000;
    some.forEach((s) => (s.frequency = share));
  }
  return statements;
};

export const changeStatement = (statements, statementId, frequency, character) =>
  shareFrequencies(
    changeStatementShape(statements, statementId, frequency, character),
    statementId,
    frequency,
    character
  );

const changeStatementShape = (
  statements,
  statetmentId,
  frequency,
  character
) => {
  let taxonId = 0;

  // Set the character
  statements = statements.map((statement) => {
    if (statement.id === statetmentId) {
      statement.frequency = frequency;
      taxonId = statement.taxon;
    }
    return statement;
  });

  // If the character is non-exclusive, the rest is not affected and we return as is
  if (character.type === "non-exclusive") {
    return statements;
  }

  // Otherwise, they are mutually exclusive
  // If the new frequency is 1, all others are 0
  if (frequency === 1) {
    return statements.map((statement) => {
      if (
        statement.character === character.id &&
        statement.taxon === taxonId &&
        statement.id !== statetmentId
      ) {
        statement.frequency = 0;
      }
      return statement;
    });
  }
  // If the new frequency is 0, and there is one other, that other has to be 1
  else if (frequency === 0 && character.states.length === 2) {
    // for loop is more efficient as we want to break when finding the right one
    for (let index = 0; index < statements.length; index++) {
      const statement = statements[index];

      if (
        statement.character === character.id &&
        statement.taxon === taxonId &&
        statement.id !== statetmentId
      ) {
        statements[index].frequency = 1;
        break;
      }
    }
    return statements;
  }
  // If the new frequency is 0, and there are 2 or more others but they are all zero, delete those others
  else if (
    frequency === 0 &&
    statements.filter(
      (s) =>
        s.character === character.id && s.taxon === taxonId && s.frequency !== 0
    ).length === 0
  ) {
    return statements.map((s) => {
      if (
        s.character === character.id &&
        s.taxon === taxonId &&
        s.id !== statetmentId
      ) {
        s.frequency = undefined;
      }
      return s;
    });
  }
  // If the frequency is >0 and <1, and there is one other, that needs to be the reverse
  else if (frequency > 0 && frequency < 1 && character.states.length === 2) {
    // for loop is more efficient as we want to break when finding the right one
    for (let index = 0; index < statements.length; index++) {
      const statement = statements[index];
      if (
        statement.character === character.id &&
        statement.taxon === taxonId &&
        statement.id !== statetmentId
      ) {
        statements[index].frequency = 1.0 - frequency;
        break;
      }
    }
    return statements;
  }
  // If the frequency is >0 and <1, there can be no siblings with frequency 1, so make those the reverse
  else if (
    frequency > 0 &&
    frequency < 1 &&
    statements.filter(
      (s) =>
        s.character === character.id && s.taxon === taxonId && s.frequency === 1
    ).length > 0
  ) {
    return statements.map((s) => {
      if (
        s.character === character.id &&
        s.taxon === taxonId &&
        s.frequency === 1
      ) {
        s.frequency = 1.0 - frequency;
      }
      return s;
    });
  }
  // If the frequency is >0 and <1, not all others can be 0, so nullify them if this is the case
  else if (
    frequency > 0 &&
    frequency < 1 &&
    statements.filter(
      (s) =>
        s.character === character.id && s.taxon === taxonId && s.frequency === 0
    ).length ===
      character.states.length - 1
  ) {
    return statements.map((s) => {
      if (
        s.character === character.id &&
        s.taxon === taxonId &&
        s.frequency === 0
      ) {
        s.frequency = undefined;
      }
      return s;
    });
  }
  // If the frequenct is 0 and all but one siblings are also 0, the last one has to be 1
  else if (
    frequency === 0 &&
    statements.filter(
      (s) =>
        s.character === character.id && s.taxon === taxonId && s.frequency === 0
    ).length ===
      character.states.length - 1
  ) {
    // for loop is more efficient as we want to break when finding the right one
    for (let index = 0; index < statements.length; index++) {
      const statement = statements[index];
      if (
        statement.character === character.id &&
        statement.taxon === taxonId &&
        statement.frequency !== 0
      ) {
        statements[index].frequency = 1;
        break;
      }
    }
    return statements;
  }

  // Otherwise, it is a special case somehow
  console.warn("No logic found for sibling statements");
  return statements;
};

export const getStatementIcon = (freq) => {
  const alwaysIcon = (
    <span role="img" aria-label="Checkmark">
      ✅
    </span>
  );
  const sometimesIcon = (
    <span role="img" aria-label="Checkmark">
      🟨
    </span>
  );
  const neverIcon = (
    <span role="img" aria-label="Checkmark">
      ❌
    </span>
  );
  if (freq === 1) {
    return alwaysIcon;
  } else if (freq === 0) {
    return neverIcon;
  } else if (freq > 0) {
    return sometimesIcon;
  }
  return "";
};

/**
 * Formats a numerical value for display in the table.
 * @param {Array|null} value - The numerical range [min, max]
 * @param {object} character - The character object (for unit)
 * @param {Array} languages - Available languages
 * @returns {string} Formatted display string
 */
export const getNumericalDisplay = (value, character, languages) => {
  if (!Array.isArray(value)) {
    return "";
  }

  const [min, max] = value;

  if (min == null && max == null) {
    return "";
  }

  if (min != null && max != null) {
    if (min === max) {
      return String(min);
    }
    return `${min}–${max}`;
  }

  if (min != null) {
    return `≥${min}`;
  }

  if (max != null) {
    return `≤${max}`;
  }

  return "";
};

export const printTaxonName = (
  taxon,
  language,
  scientificName = true,
  label = true
) => {
  let string = "";

  if (scientificName && taxon.hasOwnProperty("scientificName")) {
    string += taxon.scientificName;
  }

  if (label && taxon.hasOwnProperty("label") && taxon.label && taxon.label[language]) {
    if (string) {
      string += " ";
    }
    string += "(" + taxon.label[language] + ")";
  }

  if (!string) {
    string = "(unnamed)";
  }

  return string.trim();
};

export const isNumericalCharacter = (character) =>
  !!character && character.type === "numerical";

// a numerical statement value has to be an array of two numbers [min, max]
export const isValidRange = (value) =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every((v) => typeof v === "number" && Number.isFinite(v));

export const sortRange = (value) =>
  value[0] <= value[1] ? value : [value[1], value[0]];

// the defaults a character gets when it is made numerical, as the schema requires all of them
export const numericalDefaults = { min: 0, max: 100, stepSize: 1, unit: {} };

/**
 * Lists what is missing or wrong for a numerical character to be valid Clavis.
 * @param {object} character - The character object
 * @param {Array} languages - Languages of the key (to check the unit)
 * @returns {Array} Problems as readable strings, empty when the character is fine
 */
export const getNumericalCharacterProblems = (character, languages = []) => {
  if (!isNumericalCharacter(character)) {
    return [];
  }
  let problems = [];
  const isNumber = (v) => typeof v === "number" && Number.isFinite(v);

  if (!isNumber(character.min)) problems.push("The lowest possible value (min) is missing.");
  if (!isNumber(character.max)) problems.push("The highest possible value (max) is missing.");
  if (isNumber(character.min) && isNumber(character.max) && character.min >= character.max) {
    problems.push("The lowest possible value (min) has to be below the highest (max).");
  }
  if (!isNumber(character.stepSize)) {
    problems.push("The step size is missing.");
  } else if (character.stepSize <= 0) {
    problems.push("The step size has to be above 0.");
  }
  if (character.unit === undefined) {
    problems.push("The unit is missing.");
  } else if (
    typeof character.unit === "object" &&
    languages.some((l) => !character.unit[l])
  ) {
    problems.push(
      "The unit is not filled in for every language (" +
        languages.filter((l) => !character.unit[l]).join(", ") +
        "). Use e.g. 'mm', 'spots' or 'legs'."
    );
  }
  if (character.states) {
    problems.push("A numerical character cannot have states.");
  }
  return problems;
};

/**
 * Lists what is wrong with one numerical statement.
 * @param {object} statement - The statement, with a [min, max] value
 * @param {object} character - Its numerical character
 * @returns {Array} Problems as readable strings, empty when the statement is fine
 */
export const getNumericalStatementProblems = (statement, character) => {
  let problems = [];
  if (!isValidRange(statement.value)) {
    problems.push("The range is incomplete.");
    return problems;
  }
  const [low, high] = sortRange(statement.value);
  if (
    (typeof character.min === "number" && low < character.min) ||
    (typeof character.max === "number" && high > character.max)
  ) {
    problems.push(
      `The range ${getNumericalDisplay(statement.value)} is outside the possible values of the character (${character.min}–${character.max}).`
    );
  }
  if (!(statement.frequency >= 0 && statement.frequency <= 1)) {
    problems.push("The frequency is missing.");
  }
  return problems;
};
