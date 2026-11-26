// The Clavis schema allows several fields in more than one shape: a single
// value or a list, a plain string or an object with one string per language.
// The editor works with one shape per field. This converts a loaded key into
// those shapes without losing anything, so every key the schema accepts loads.

// Fields that are a localizedString or localizedUrl in the schema, per object type.
const LOCALIZED = {
  root: ["title", "description", "descriptionDetails", "descriptionUrl", "audience", "source", "sourceUrl"],
  geography: ["name"],
  person: ["name", "url"],
  organization: ["name", "url"],
  userRequirement: ["title", "warning", "description", "descriptionDetails", "descriptionUrl"],
  taxon: ["placeholderName", "vernacularName", "description", "descriptionDetails", "descriptionUrl", "followUp"],
  character: ["title", "description", "descriptionDetails", "descriptionUrl", "unit"],
  state: ["title", "description", "descriptionDetails", "descriptionUrl"],
  statement: ["description", "descriptionDetails", "descriptionUrl"],
  mediaFile: ["title"],
};

// A list with one item becomes that item; longer lists are kept as they are.
const single = (value) =>
  Array.isArray(value) && value.length === 1 ? value[0] : value;

const localize = (item, type, languages) => {
  if (!item || typeof item !== "object") return;
  for (const field of LOCALIZED[type]) {
    if (typeof item[field] === "string") {
      const text = item[field];
      item[field] = {};
      for (const language of languages) item[field][language] = text;
    }
  }
};

const normalizeMediaFile = (file, languages) => {
  if (!file || typeof file !== "object") return;
  localize(file, "mediaFile", languages);
  file.creator = single(file.creator);
  if (file.creator === undefined) delete file.creator;
};

export const normalizeClavis = (clavis) => {
  if (!clavis || typeof clavis !== "object") return clavis;

  if (typeof clavis.language === "string") clavis.language = [clavis.language];
  if (!Array.isArray(clavis.language)) clavis.language = [];
  const languages = clavis.language;

  localize(clavis, "root", languages);
  if (clavis.creator !== undefined) clavis.creator = single(clavis.creator);
  localize(clavis.geography, "geography", languages);

  for (const person of clavis.persons || []) {
    localize(person, "person", languages);
    if (person.affiliation !== undefined) person.affiliation = single(person.affiliation);
  }
  for (const organization of clavis.organizations || []) {
    localize(organization, "organization", languages);
  }
  for (const requirement of clavis.userRequirements || []) {
    localize(requirement, "userRequirement", languages);
  }

  const walkTaxa = (taxa) => {
    for (const taxon of taxa || []) {
      localize(taxon, "taxon", languages);
      if (taxon.media !== undefined) taxon.media = single(taxon.media);
      if (taxon.externalReference !== undefined)
        taxon.externalReference = single(taxon.externalReference);
      walkTaxa(taxon.children);
    }
  };
  walkTaxa(clavis.taxa);

  for (const character of clavis.characters || []) {
    localize(character, "character", languages);
    if (character.media !== undefined) character.media = single(character.media);
    if (character.states && !Array.isArray(character.states))
      character.states = [character.states];
    for (const state of character.states || []) {
      localize(state, "state", languages);
      if (state.media !== undefined) state.media = single(state.media);
    }
  }

  for (const statement of clavis.statements || []) {
    localize(statement, "statement", languages);
    if (statement.media !== undefined) statement.media = single(statement.media);
  }

  for (const element of clavis.mediaElements || []) {
    const media = element.mediaElement;
    if (!media || typeof media !== "object") continue;
    // A mediaElement may also be one per language; with a single language
    // it is the same as a plain mediaElement.
    if (!("file" in media)) {
      const keys = Object.keys(media);
      if (keys.length === 1 && /^[a-z]{2}$/.test(keys[0])) element.mediaElement = media[keys[0]];
    }
    const plain = element.mediaElement;
    if (plain && "file" in plain) {
      plain.file = single(plain.file);
      if (Array.isArray(plain.file)) plain.file.forEach((f) => normalizeMediaFile(f, languages));
      else normalizeMediaFile(plain.file, languages);
    }
  }

  return clavis;
};
