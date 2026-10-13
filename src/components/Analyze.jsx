import React, { useState, useEffect, useMemo } from "react";
import {
  Card,
  Alert,
  AlertTitle,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "@mui/material";
import { findDeadEnds } from "../deadEnds";

import {
  getTaxon,
  cleanClavis,
  printTaxonName,
  getBestString,
  isValidRange,
  isNumericalCharacter,
  getNumericalCharacterProblems,
  getNumericalStatementProblems,
} from "../Utils";

function Analyze({ clavis, setLoadingPage }) {
  const [analysis, setAnalysis] = useState({});
  const [cleaningWarnings, setCleaningWarnings] = useState([]);

  const getAncestry = (taxa, resultObject = {}, ancestry = []) => {
    taxa.forEach((taxon) => {
      resultObject[taxon.id] = ancestry.concat([taxon.id]);
      if (taxon.children) {
        resultObject = getAncestry(
          taxon.children,
          resultObject,
          resultObject[taxon.id]
        );
      }
    });
    return resultObject;
  };

  const taxonomy = getAncestry(clavis.taxa);

  const getFacts = (taxon, freq) => {
    return clavis.statements
      .filter((s) => taxonomy[taxon].includes(s.taxon) && s.frequency === freq)
      .map((s) => s.value);
  };

  // The overall [min, max] a taxon (including what its ancestors state) can have for a numerical character
  const getNumericalHull = (taxon, characterId) => {
    const ranges = clavis.statements
      .filter(
        (s) =>
          s.character === characterId &&
          taxonomy[taxon].includes(s.taxon) &&
          s.frequency > 0 &&
          isValidRange(s.value)
      )
      .map((s) => s.value);
    if (!ranges.length) return undefined;
    return [
      Math.min(...ranges.map((r) => Math.min(...r))),
      Math.max(...ranges.map((r) => Math.max(...r))),
    ];
  };

  // Two taxa can be told apart by a numerical character if their ranges do not overlap
  const areNumericallyDiscernable = (taxonX, taxonY) =>
    clavis.characters.filter(isNumericalCharacter).some((character) => {
      const x = getNumericalHull(taxonX, character.id);
      const y = getNumericalHull(taxonY, character.id);
      return !!x && !!y && (x[1] < y[0] || y[1] < x[0]);
    });

  const areDiscernable = (taxonX, taxonY) => {
    if (areNumericallyDiscernable(taxonX, taxonY)) {
      return true;
    }

    let all_facts = getFacts(taxonX, 1).concat(getFacts(taxonY, 0));

    for (let index = 0; index < all_facts.length; index++) {
      if (all_facts.lastIndexOf(all_facts[index]) !== index) {
        return true;
      }
    }

    all_facts = getFacts(taxonX, 0).concat(getFacts(taxonY, 1));

    for (let index = 0; index < all_facts.length; index++) {
      if (all_facts.lastIndexOf(all_facts[index]) !== index) {
        return true;
      }
    }

    return false;
  };

  const getEndpoints = (taxa) => {
    let result = [];

    taxa.forEach((taxon) => {
      if (taxon.isEndPoint && taxon.children && taxon.children.length) {
        // If this is an endpoint with children, add the children as endpoints with parent's scientificName
        taxon.children.forEach((child) => {
          result.push({
            id: child.id,
            scientificName: taxon.scientificName,
            label: child.label,
          });
        });
      } else if (taxon.isEndPoint || !taxon.children || !taxon.children.length) {
        // Regular endpoint without children, or leaf taxon
        result = result.concat([
          {
            id: taxon.id,
            scientificName: taxon.scientificName,
            label: taxon.label,
          },
        ]);
      } else if (taxon.children && taxon.children.length) {
        // Not an endpoint but has children, recurse
        result = result.concat(getEndpoints(taxon.children));
      }
    });

    return result;
  };

  const endpoints = getEndpoints(clavis.taxa);

  const getIndiscernables = (taxa) => {
    let results = [];

    if (taxa.length < 2) {
      return results;
    }

    const focal = taxa[0];
    const rest = taxa.slice(1);
    rest.forEach((restTaxon) => {
      if (!areDiscernable(focal.id, restTaxon.id)) {
        results = results.concat([[focal, restTaxon]]);
      }
    });

    results = results.concat(getIndiscernables(rest));
    return results;
  };

  // Returns characters for which there are taxa with a number of statements not matching the number of states (i.e. not fully scored)

  const getIncompleteStatements = () => {
    let result = clavis.characters.filter((character) => {
      // Skip numerical characters (they don't have states to count)
      if (character.type === "numerical" || !character.states) return false;

      // Get all statements for this character
      let statements = clavis.statements
        .filter((statement) => statement.frequency >= 0)
        .filter((statement) => statement.character === character.id);

      // Group those statements by taxon
      let groupByTaxon = statements.reduce((group, statement) => {
        const { taxon } = statement;
        group[taxon] = group[taxon] ?? [];
        group[taxon].push(statement);
        return group;
      }, {});

      // A character is incompletely scored when there are taxa with fewer statements than the character has states
      let incompletelyScored = Object.values(groupByTaxon).filter(
        (item) => item.length < character.states.length
      );

      return incompletelyScored.length > 0;
    });

    return result;
  };

  const getInvalidStatements = () => {
    let errors = [];

    // Per taxon and character the frequencies add up to at most 1 (Clavis)
    const sums = {};
    clavis.statements.forEach((statement) => {
      if (statement.frequency > 0) {
        const k = statement.taxon + "|" + statement.character;
        sums[k] = (sums[k] || 0) + statement.frequency;
      }
    });
    Object.entries(sums).forEach(([k, total]) => {
      if (total > 1 + 1e-6) {
        const [taxon, characterId] = k.split("|");
        const character = clavis.characters.find((c) => c.id === characterId);
        errors = errors.concat({
          character: character ? getBestString(character.title, clavis.language) : characterId,
          taxon: getTaxon(clavis.taxa, taxon),
          reason: `the frequencies add up to ${Math.round(total * 100) / 100}, more than 1. Only one value can be observed on a specimen, so "always" leaves no room for other values, and values that occur "in some cases" share.`,
        });
      }
    });

    // Numerical ranges have to be complete, and within the possible values of the character;
    // a numerical character takes one range per taxon
    clavis.characters.filter(isNumericalCharacter).forEach((character) => {
      const perTaxon = {};
      clavis.statements
        .filter((statement) => statement.character === character.id)
        .forEach((statement) => {
          perTaxon[statement.taxon] = (perTaxon[statement.taxon] || 0) + 1;
        });
      Object.entries(perTaxon)
        .filter(([, count]) => count > 1)
        .forEach(([taxon, count]) => {
          errors = errors.concat({
            character: getBestString(character.title, clavis.language),
            taxon: getTaxon(clavis.taxa, taxon),
            reason: `${count} ranges; a numerical character takes one range per taxon.`,
          });
        });
      clavis.statements
        .filter((statement) => statement.character === character.id && statement.frequency !== 1)
        .forEach((statement) => {
          errors = errors.concat({
            character: getBestString(character.title, clavis.language),
            taxon: getTaxon(clavis.taxa, statement.taxon),
            reason: "a range has a frequency other than 1; for a numerical character it is always 1.",
          });
        });

      clavis.statements
        .filter((statement) => statement.character === character.id)
        .forEach((statement) => {
          getNumericalStatementProblems(statement, character).forEach((reason) => {
            errors = errors.concat({
              character: getBestString(character.title, clavis.language),
              taxon: getTaxon(clavis.taxa, statement.taxon),
              reason: reason,
            });
          });
        });
    });

    clavis.characters.forEach((character) => {
      // Skip numerical characters (validation rules don't apply)
      if (character.type === "numerical" || !character.states) return;

      // Get all statements for this character
      let statements = clavis.statements
        .filter((statement) => statement.frequency >= 0)
        .filter((statement) => statement.character === character.id);

      // Group those statements by taxon
      let groupByTaxon = statements.reduce((group, statement) => {
        const { taxon } = statement;
        group[taxon] = group[taxon] ?? [];
        group[taxon].push(statement);
        return group;
      }, {});

      Object.values(groupByTaxon).forEach((item) => {
        // If there is a 1, there can't be anything else than 0
        if (
          item.filter((x) => x.frequency === 1).length > 0 &&
          item.filter((x) => x.frequency === 0).length !==
            character.states.length - 1
        ) {
          errors = errors.concat({
            character: character.title[clavis.language[0]],
            taxon: getTaxon(clavis.taxa, item[0].taxon),
            reason: "There is a 1, there can't be anything else than 0",
          });
        }

        // There cannot be only one 0.5
        if (
          item.filter((x) => x.frequency > 0 && x.frequency < 1).length === 1
        ) {
          errors = errors.concat({
            character: character.title[clavis.language[0]],
            taxon: getTaxon(clavis.taxa, item[0].taxon),
            reason: "There cannot be only one 0.5",
          });
        }

        // Only zeroes is not allowed
        if (
          item.filter((x) => x.frequency === 0).length ===
          character.states.length
        ) {
          errors = errors.concat({
            character: character.title[clavis.language[0]],
            taxon: getTaxon(clavis.taxa, item[0].taxon),
            reason: "Only zeroes is not allowed",
          });
        }
      });
    });

    return errors;
  };

  useEffect(() => {
    setLoadingPage("");
  }, [setLoadingPage]);

  if (!analysis.cleaned) {
    let cleaningLog = cleanClavis(clavis);
    clavis = cleaningLog.clavis;
    setCleaningWarnings(cleaningLog.warnings);
    setAnalysis((analysis) => Object.assign({}, analysis, { cleaned: true }));
  }

  if (analysis.cleaned && !analysis.indiscernables) {
    setAnalysis((analysis) =>
      Object.assign({}, analysis, { indiscernables: [] })
    );
    setAnalysis((analysis) =>
      Object.assign({}, analysis, {
        indiscernables: getIndiscernables(endpoints),
      })
    );
  }

  if (analysis.cleaned && !analysis.incompleteStatements) {
    setAnalysis((analysis) =>
      Object.assign({}, analysis, { incompleteStatements: [] })
    );
    setAnalysis((analysis) =>
      Object.assign({}, analysis, {
        incompleteStatements: getIncompleteStatements(),
      })
    );
  }

  if (analysis.cleaned && !analysis.characterProblems) {
    setAnalysis((analysis) =>
      Object.assign({}, analysis, {
        characterProblems: clavis.characters
          .map((character) => ({
            character,
            problems: getNumericalCharacterProblems(character, clavis.language),
          }))
          .filter((x) => x.problems.length),
      })
    );
  }

  if (analysis.cleaned && !analysis.invalidStatements) {
    setAnalysis((analysis) =>
      Object.assign({}, analysis, { invalidStatements: [] })
    );
    setAnalysis((analysis) =>
      Object.assign({}, analysis, {
        invalidStatements: getInvalidStatements(),
      })
    );
  }

  // computed from the key as given, before the cleaning above changes anything
  const deadEnds = useMemo(() => findDeadEnds(clavis), [clavis]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <h1 className="bp4-heading">Analysis</h1>

      <Card style={{ marginBottom: "1em" }}>
        {!deadEnds.deadEnds.length && deadEnds.complete && (
          <Alert severity="success">
            <AlertTitle>No dead ends</AlertTitle>
            Whichever taxa remain, after any answers or after removing taxa by
            hand, the key always has a question to ask as long as it holds data
            that tells them apart.
          </Alert>
        )}
        {!deadEnds.complete && (
          <Alert severity="warning">
            The check for dead ends stopped before it was finished, so the
            list below may be incomplete.
          </Alert>
        )}
        {!!deadEnds.deadEnds.length && (
          <>
            <Alert severity="error">
              <AlertTitle>
                {deadEnds.deadEnds.length} dead end
                {deadEnds.deadEnds.length === 1 ? "" : "s"}
              </AlertTitle>
              A question is only asked when every remaining taxon has data for
              it. So a taxon without data for a character hides that character
              whenever it is among the remaining taxa, also for taxa the
              character tells apart perfectly. Below are the smallest sets of
              taxa where the key then has no question left, although it holds
              data that separates them. Users can reach each of them, by
              answering or by removing taxa by hand.
            </Alert>

            <h3 style={{ margin: "1em 16px 0" }}>Where to add data first</h3>
            <p style={{ margin: "0.5em 16px" }}>
              Characters ranked by how many dead ends they would open if the
              listed taxa had data for them. Characters that every taxon has
              (every animal has a body length, not every one has wings) are the
              best to fill; whether that is so is your judgment, the number of
              taxa that already have data can help.
            </p>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Character</TableCell>
                  <TableCell>Taxa with data</TableCell>
                  <TableCell>Dead ends it opens</TableCell>
                  <TableCell>Add data for (dead ends)</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {deadEnds.suggestions.slice(0, 25).map((s) => (
                  <TableRow key={s.title}>
                    <TableCell>{s.title}</TableCell>
                    <TableCell>
                      {s.taxaWithData} of {s.taxa}
                    </TableCell>
                    <TableCell>{s.deadEnds}</TableCell>
                    <TableCell>
                      {s.addDataFor
                        .slice(0, 8)
                        .map((c) => `${c.taxon} (${c.deadEnds})`)
                        .join(", ")}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            <h3 style={{ margin: "1em 16px 0" }}>The dead ends</h3>
            <ul>
              {deadEnds.deadEnds.slice(0, 30).map((d) => (
                <li key={d.taxa.join("|")} style={{ marginBottom: "0.5em" }}>
                  <b>{d.taxa.join(", ")}</b>
                  <ul>
                    {d.fixes.slice(0, 4).map((f) => (
                      <li key={f.title}>
                        {f.title}:{" "}
                        {f.missing.length
                          ? "no data for " + f.missing.join(", ")
                          : "its logical requirement is not met"}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
              {deadEnds.deadEnds.length > 30 && (
                <li>… and {deadEnds.deadEnds.length - 30} more</li>
              )}
            </ul>
          </>
        )}
      </Card>

      <Card>
        {cleaningWarnings &&
          cleaningWarnings.map((warning) => (
            <Alert severity="error">{warning}</Alert>
          ))}
      </Card>

      <Card>
        {analysis?.characterProblems &&
          analysis.characterProblems.map(({ character, problems }) => (
            <Alert severity="error" key={character.id}>
              "{getBestString(character.title, clavis.language)}" is not a
              valid numerical character: {problems.join(" ")}
            </Alert>
          ))}
      </Card>

      <Card>
        {analysis?.incompleteStatements &&
          analysis.incompleteStatements.map((character) => (
            <Alert severity="warning" key={character.id}>
              "{character.title[clavis.language[0]]}" has incomplete scoring
            </Alert>
          ))}
      </Card>

      <Card>
        {analysis?.invalidStatements &&
          analysis.invalidStatements.map((error) => (
            <Alert severity="warning">
              {printTaxonName(error.taxon, clavis.language[0])}
              has invalid scoring for "{error.character}": {error.reason}
            </Alert>
          ))}
      </Card>

      <Card>
        {analysis?.indiscernables &&
          analysis.indiscernables.map((x) => (
            <Alert severity="warning" key={x[0].id + x[1].id}>
              {printTaxonName(x[0], clavis.language[0])} and{" "}
              {printTaxonName(x[1], clavis.language[0])} are not discernable
            </Alert>
          ))}
      </Card>
    </div>
  );
}

export default Analyze;
