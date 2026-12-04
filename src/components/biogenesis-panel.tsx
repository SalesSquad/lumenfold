import { useEffect, useRef, useState } from "react";
import { EXAMPLES, compileSource, parsePdb, parseSmiles } from "../lib/biogenesis";
import { getGenMolAvailability, generateWithGenMol } from "../lib/biogenesis.functions";
import type { GenMolAvailability, GenMolMolecule, GenMolRequest } from "../lib/genmol";
import { exportOpenUsd } from "../lib/openusd";
import { getLoadedCenterCoordinates } from "../lib/core/geometry";
import type { LumenfoldScene } from "../lib/scene";
import type { LumenfoldSource } from "../lib/source";

type Props = { scene: LumenfoldScene; onCompile: (scene: LumenfoldScene) => void };
export function BioGenesisPanel({ scene, onCompile }: Props) {
  const [format, setFormat] = useState<"smiles" | "pdb">("smiles");
  const [input, setInput] = useState<string>(EXAMPLES.caffeine.input);
  const [label, setLabel] = useState<string>(EXAMPLES.caffeine.label);
  const [ligands, setLigands] = useState(false);
  const [message, setMessage] = useState("");
  const [availability, setAvailability] = useState<GenMolAvailability | null>(null);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<GenMolMolecule[]>([]);
  const [selected, setSelected] = useState(0);
  const [compiledSource, setCompiledSource] = useState<LumenfoldSource | null>(null);
  const [request, setRequest] = useState<GenMolRequest>({
    smiles: "[*{20-30}]",
    num_molecules: 8,
    temperature: "1",
    noise: "1",
    step_size: 1,
    scoring: "QED",
    unique: true,
  });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    getGenMolAvailability()
      .then((value) => {
        if (mounted.current) setAvailability(value);
      })
      .catch(() => {
        if (mounted.current)
          setMessage("GenMol configuration could not be checked. Local compilation is available.");
      });
    return () => {
      mounted.current = false;
    };
  }, []);
  const compile = (generated?: GenMolMolecule) => {
    try {
      const options = {
        label: generated ? "GenMol molecule" : label || "BioGenesis",
        ...(generated ? { provider: "NVIDIA", model: "GenMol" } : {}),
      };
      const source = generated
        ? parseSmiles(generated.smiles, options)
        : format === "smiles"
          ? parseSmiles(input, options)
          : parsePdb(input, { ...options, includeLigands: ligands });
      setCompiledSource(source);
      onCompile(compileSource(source));
      setMessage(
        `Compiled ${source.nodes.length} nodes and ${source.edges.length} connections. Raw input stays out of the scene.`,
      );
    } catch (error) {
      setCompiledSource(null);
      setMessage(error instanceof Error ? error.message : "Could not compile this structure.");
    }
  };
  const exportUsd = () => {
    if (!compiledSource) return;
    try {
      const artifact = exportOpenUsd(compiledSource, { centerCoordinates: getLoadedCenterCoordinates() }),
        blob = new Blob([artifact.text], { type: "model/vnd.usda" }),
        url = URL.createObjectURL(blob),
        link = document.createElement("a");
      link.href = url;
      link.download = artifact.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(
        `Exported ${artifact.filename} · ${artifact.bytes.toLocaleString()} bytes · source graph stayed in this panel.`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "OpenUSD export could not be created.");
    }
  };
  const updateRequest = (patch: Partial<GenMolRequest>) => {
    setRequest((current) => ({ ...current, ...patch }));
    setCompiledSource(null);
  };
  const generate = async () => {
    if (busy) return;
    setBusy(true);
    setCompiledSource(null);
    setResults([]);
    setMessage("Generating molecules…");
    try {
      const result = await generateWithGenMol({ data: request });
      if (!mounted.current) return;
      if (result.ok) {
        setResults(result.molecules);
        setSelected(0);
        setMessage(`${result.molecules.length} molecules returned. Select one to compile locally.`);
      } else setMessage(result.error);
    } catch {
      if (mounted.current)
        setMessage("Generation could not complete. Review the SAFE input and try again.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  return (
    <div className="biogenesis-panel">
      <p className="bio-intro">
        Turn molecular structure into light. Structural art, without chemistry validation.
      </p>
      <div className="action-row" aria-label="Structure examples">
        {Object.entries(EXAMPLES).map(([key, example]) => (
          <button
            key={key}
            onClick={() => {
              setInput(example.input);
              setLabel(example.label);
              setFormat(key === "backbone" ? "pdb" : "smiles");
              setCompiledSource(null);
              setMessage("");
            }}
          >
            {example.label}
          </button>
        ))}
      </div>
      <label>
        Structure format
        <select
          value={format}
          onChange={(e) => {
            setFormat(e.target.value as "smiles" | "pdb");
            setCompiledSource(null);
          }}
        >
          <option value="smiles">SMILES molecule</option>
          <option value="pdb">PDB backbone</option>
        </select>
      </label>
      <label>
        Source label
        <input
          value={label}
          maxLength={80}
          onChange={(e) => {
            setLabel(e.target.value);
            setCompiledSource(null);
          }}
        />
      </label>
      <label>
        {format === "smiles" ? "Molecule SMILES" : "PDB records"}
        <textarea
          rows={3}
          value={input}
          maxLength={format === "smiles" ? 32768 : 1000000}
          onChange={(e) => {
            setInput(e.target.value);
            setCompiledSource(null);
          }}
          spellCheck={false}
        />
      </label>
      {format === "pdb" && (
        <label className="bio-check">
          <input
            type="checkbox"
            checked={ligands}
            onChange={(e) => {
              setLigands(e.target.checked);
              setCompiledSource(null);
            }}
          />
          Include HETATM ligands and explicit CONECT bonds
        </label>
      )}
      <div className="action-row bio-compile-actions">
        <button className="bio-primary" onClick={() => compile()}>
          Compile local structure
        </button>
        {compiledSource && <button onClick={exportUsd}>Export OpenUSD (.usda)</button>}
      </div>
      <small>
        Bounded syntax parser. Stereo, atom maps and SAFE templates are unsupported locally. PDB
        uses first-model CA atoms; ligands are optional. OpenUSD uses instanced atom prototypes and
        linear bond curves. The source graph stays only in this open panel; recompile after
        reopening to export it again.
      </small>
      <details className="bio-generation">
        <summary>
          NVIDIA GenMol ·{" "}
          {availability
            ? availability.configured
              ? `${availability.mode} configured`
              : "not configured"
            : "checking configuration"}
        </summary>
        <p>
          Configuration is not a readiness check. Generation runs only when requested. Input uses
          SAFE notation; no SMILES-to-SAFE conversion is installed.
        </p>
        <label>
          SAFE generation input
          <input
            value={request.smiles}
            maxLength={32768}
            onChange={(e) => updateRequest({ smiles: e.target.value })}
            spellCheck={false}
          />
        </label>
        <div className="bio-settings">
          <label>
            Molecules
            <input
              type="number"
              min={1}
              max={32}
              value={request.num_molecules}
              onChange={(e) => {
                const value = Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : 1;
                updateRequest({ num_molecules: Math.max(1, Math.min(32, value)) });
              }}
            />
          </label>
          <label>
            Temperature
            <input
              type="number"
              min={0.01}
              max={10}
              step="0.01"
              value={request.temperature}
              onChange={(e) => updateRequest({ temperature: e.target.value })}
            />
          </label>
          <label>
            Noise
            <input
              type="number"
              min={0}
              max={2}
              step="0.01"
              value={request.noise}
              onChange={(e) => updateRequest({ noise: e.target.value })}
            />
          </label>
          <label>
            Step size
            <input
              type="number"
              min={1}
              max={10}
              value={request.step_size}
              onChange={(e) => updateRequest({ step_size: e.target.valueAsNumber })}
            />
          </label>
          <label>
            Scoring
            <select
              value={request.scoring}
              onChange={(e) => updateRequest({ scoring: e.target.value as "QED" | "LogP" })}
            >
              <option>QED</option>
              <option>LogP</option>
            </select>
          </label>
          <label className="bio-check">
            <input
              type="checkbox"
              checked={request.unique}
              onChange={(e) => updateRequest({ unique: e.target.checked })}
            />
            Unique only
          </label>
        </div>
        <button disabled={!availability?.configured || busy} onClick={generate}>
          {busy ? "Generating…" : "Generate molecules"}
        </button>
        {results.length > 0 && (
          <div className="bio-results">
            <label>
              Generated molecule
              <select
                value={selected}
                onChange={(e) => {
                  setSelected(Number(e.target.value));
                  setCompiledSource(null);
                }}
              >
                {results.map((m, i) => (
                  <option key={i} value={i}>
                    {i + 1} · score {m.score.toFixed(3)} · {m.smiles.slice(0, 40)}
                  </option>
                ))}
              </select>
            </label>
            <p className="bio-smiles">{results[selected].smiles}</p>
            <button onClick={() => compile(results[selected])}>Compile selected molecule</button>
          </div>
        )}
      </details>
      {scene.source && (
        <details className="bio-provenance">
          <summary>Scene provenance · {scene.source.label}</summary>
          <dl>
            <dt>Source</dt>
            <dd>
              {scene.source.kind} · {scene.source.nodeCount} nodes · {scene.source.edgeCount}{" "}
              connections
            </dd>
            <dt>Provider / model</dt>
            <dd>
              {scene.source.provider} {scene.source.model}
            </dd>
            <dt>Raw input digest (FNV-1a)</dt>
            <dd>{scene.source.inputDigest}</dd>
            <dt>Structural digest (FNV-1a)</dt>
            <dd>{scene.source.structuralDigest}</dd>
            <dt>Compiler</dt>
            <dd>
              {scene.source.method} · {scene.source.version}
            </dd>
          </dl>
        </details>
      )}
      <p role="status" className="bio-status">
        {message}
      </p>
    </div>
  );
}
