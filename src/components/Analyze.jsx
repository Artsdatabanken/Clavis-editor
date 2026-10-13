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
  isNumericalCharacter,
  getNumericalCharacterProblems,
  getNumericalStatementProblems,
} from "../Utils";

function Analyze({ clavis, setLoadingPage }) {
  const [analysis, setAnalysis] = useState({});
  const [cleaningWarnings, setCleaningWarnings] = useState([]);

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

      // States a taxon has no statement for count as 0 (implied), as the player reads them, so only
      // a group where every statement is 0 is wrong: the taxon could then take no value at all.
      // Groups adding up to more than 1 are reported above.
      Object.values(groupByTaxon).forEach((item) => {
        if (item.every((x) => x.frequency === 0)) {
          errors = errors.concat({
            character: getBestString(character.title, clavis.language),
            taxon: getTaxon(clavis.taxa, item[0].taxon),
            reason: "every state is 0, so the taxon can have no value at all.",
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
            hand, the key always has a question to ask.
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
            <Alert severity={deadEnds.deadEnds.some((d) => d.fixable) ? "error" : "warning"}>
              <AlertTitle>
                {deadEnds.deadEnds.length} dead end
                {deadEnds.deadEnds.length === 1 ? "" : "s"}
              </AlertTitle>
              The smallest sets of remaining taxa where the key has nothing more
              to ask, also after an answer they all share (a question that only
              narrows them down). Users can reach each of them, by answering or
              by removing taxa by hand. A question is only asked when every
              remaining taxon has data for it, so a taxon without data for a
              character hides it whenever that taxon remains.{" "}
              {deadEnds.deadEnds.filter((d) => d.fixable).length} of them could
              be opened with more data;{" "}
              {deadEnds.deadEnds.filter((d) => !d.fixable).length} the data
              cannot get past (the taxa share a value on everything they all
              have).
            </Alert>

            {!!deadEnds.suggestions.length && (<>
            <h3 style={{ margin: "1em 16px 0" }}>Where to add data first</h3>
            <p style={{ margin: "0.5em 16px" }}>
              Characters ranked by how many dead ends they could open if the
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
                  <TableCell>Dead ends it could open</TableCell>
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
            </>)}

            <h3 style={{ margin: "1em 16px 0" }}>The dead ends</h3>
            <ul>
              {deadEnds.deadEnds.slice(0, 30).map((d) => (
                <li key={d.taxa.join("|")} style={{ marginBottom: "0.5em" }}>
                  <b>{d.taxa.join(", ")}</b>
                  {!d.fixable && ": the data cannot get past this"}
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
        {analysis?.invalidStatements &&
          analysis.invalidStatements.map((error) => (
            <Alert severity="warning">
              {printTaxonName(error.taxon, clavis.language[0])}{" "}
              has invalid scoring for "{error.character}": {error.reason}
            </Alert>
          ))}
      </Card>

      <Card>
        {deadEnds.inseparable.map(([a, b]) => (
          <Alert severity="warning" key={a + "|" + b}>
            No character separates {a} and {b}: their possible values overlap
            on every character both have.
          </Alert>
        ))}
      </Card>
    </div>
  );
}

export default Analyze;
