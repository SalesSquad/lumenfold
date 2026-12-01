#!/usr/bin/env python3
"""Optional, explicit nvMolKit Morgan fingerprint worker.

Validation and dry-run paths use only the Python standard library. Runtime is
opt-in and requires RDKit, a CUDA-enabled PyTorch, and nvMolKit.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from typing import Any, Iterable

INPUT_SCHEMA = "lumenfold.biogenesis.worker-input/v1"
OUTPUT_SCHEMA = "lumenfold.biogenesis.worker-output/v1"
WORKER_VERSION = "1.0.0"
MAX_RECORDS = 1000
MAX_LINE_BYTES = 8192
MAX_SMILES = 256
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
DIGEST_RE = re.compile(r"^[0-9a-f]{16}$")


class ContractError(ValueError):
    pass


def input_digest(text: str) -> str:
    """Raw UTF-8 FNV-1a 64-bit, identical to the app (not a security hash)."""
    value = 0xcbf29ce484222325
    for byte in text.encode("utf-8"):
        value = ((value ^ byte) * 0x100000001b3) & ((1 << 64) - 1)
    return f"{value:016x}"


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ContractError("duplicate JSON key")
        result[key] = value
    return result


def _json_object(line: str, line_number: int) -> dict[str, Any]:
    try:
        value = json.loads(line, object_pairs_hook=_unique_object, parse_constant=lambda _: (_ for _ in ()).throw(ContractError("non-finite JSON number")))
    except (json.JSONDecodeError, ContractError):
        raise ContractError(f"line {line_number}: invalid JSON record") from None
    if not isinstance(value, dict):
        raise ContractError(f"line {line_number}: record must be an object")
    return value


def validate_input(record: Any, line_number: int = 1) -> dict[str, str]:
    if not isinstance(record, dict) or set(record) != {"schema", "id", "smiles", "inputDigest"}:
        raise ContractError(f"line {line_number}: unexpected input fields")
    if record["schema"] != INPUT_SCHEMA:
        raise ContractError(f"line {line_number}: unsupported input schema")
    identifier, smiles, digest = record["id"], record["smiles"], record["inputDigest"]
    if not isinstance(identifier, str) or not ID_RE.fullmatch(identifier):
        raise ContractError(f"line {line_number}: invalid id")
    if not isinstance(smiles, str) or not 1 <= len(smiles) <= MAX_SMILES or any(ord(c) <= 32 or ord(c) >= 127 for c in smiles):
        raise ContractError(f"line {line_number}: invalid smiles length or characters")
    if not isinstance(digest, str) or not DIGEST_RE.fullmatch(digest) or digest != input_digest(smiles):
        raise ContractError(f"line {line_number}: invalid inputDigest")
    return {"id": identifier, "smiles": smiles, "inputDigest": digest}


def read_jsonl(stream: Iterable[str]) -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    total_bytes = 0
    # TextIOBase.readline(size) bounds allocation for untrusted stdin. Keep the
    # iterable path for small in-memory contract tests.
    if hasattr(stream, "readline"):
        def bounded_lines():
            while True:
                line = stream.readline(MAX_LINE_BYTES + 1)  # type: ignore[attr-defined]
                if not line:
                    return
                if len(line.encode("utf-8")) > MAX_LINE_BYTES:
                    raise ContractError("input record exceeds byte limit")
                yield line
        lines = bounded_lines()
    else:
        lines = iter(stream)
    for line_number, line in enumerate(lines, 1):
        encoded_size = len(line.encode("utf-8"))
        total_bytes += encoded_size
        if encoded_size > MAX_LINE_BYTES:
            raise ContractError(f"line {line_number}: record exceeds byte limit")
        if total_bytes > MAX_RECORDS * MAX_LINE_BYTES:
            raise ContractError("input exceeds total byte limit")
        if not line.strip():
            continue
        if len(rows) >= MAX_RECORDS:
            raise ContractError("input exceeds record limit")
        rows.append(validate_input(_json_object(line, line_number), line_number))
    if total_bytes > MAX_RECORDS * MAX_LINE_BYTES:
        raise ContractError("input exceeds total byte limit")
    if len({row["id"] for row in rows}) != len(rows):
        raise ContractError("input contains duplicate ids")
    return rows


def validate_output(record: Any) -> dict[str, Any]:
    required = {"schema", "id", "inputDigest", "method", "workerVersion", "provider", "runtime", "fingerprint"}
    if not isinstance(record, dict) or set(record) != required:
        raise ContractError("unexpected output fields")
    if record["schema"] != OUTPUT_SCHEMA or record["method"] != "MorganFingerprintGenerator(radius=2,fpSize=1024)":
        raise ContractError("unsupported output schema or method")
    if not isinstance(record["id"], str) or not ID_RE.fullmatch(record["id"]):
        raise ContractError("invalid output id")
    if not isinstance(record["inputDigest"], str) or not DIGEST_RE.fullmatch(record["inputDigest"]):
        raise ContractError("invalid output digest")
    if record["provider"] != "nvMolKit" or record["workerVersion"] != WORKER_VERSION:
        raise ContractError("invalid output provenance")
    runtime = record["runtime"]
    if not isinstance(runtime, dict) or set(runtime) != {"nvmolkit", "torch", "cudaDevice"} or not all(isinstance(runtime[k], str) and 1 <= len(runtime[k]) <= 80 for k in runtime):
        raise ContractError("invalid runtime provenance")
    bits = record["fingerprint"]
    if not isinstance(bits, list) or len(bits) != 32 or any(type(bit) is not int or not -(2**31) <= bit < 2**31 for bit in bits):
        raise ContractError("invalid fingerprint payload")
    return record


def runtime_records(rows: list[dict[str, str]]) -> list[dict[str, Any]]:
    # Imports are intentionally contained here: --check/--dry-run never load
    # optional scientific packages or probe hardware.
    try:
        import torch
        import nvmolkit
        from rdkit import Chem
        from nvmolkit.fingerprints import MorganFingerprintGenerator
    except ImportError:
        raise RuntimeError("Runtime dependencies are unavailable.") from None
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA runtime is unavailable; nvMolKit has no CPU fallback.")
    molecules = [Chem.MolFromSmiles(row["smiles"]) for row in rows]
    if any(molecule is None for molecule in molecules):
        raise RuntimeError("One or more SMILES records could not be parsed by RDKit.")
    generator = MorganFingerprintGenerator(radius=2, fpSize=1024)
    result = generator.GetFingerprints(molecules)
    packed = result.numpy()
    runtime = {
        "nvmolkit": str(getattr(nvmolkit, "__version__", "unknown"))[:80],
        "torch": str(torch.__version__)[:80],
        "cudaDevice": str(torch.cuda.get_device_name(torch.cuda.current_device()))[:80],
    }
    outputs = []
    for row, vector in zip(rows, packed, strict=True):
        output = validate_output({
            "schema": OUTPUT_SCHEMA,
            "id": row["id"],
            "inputDigest": row["inputDigest"],
            "method": "MorganFingerprintGenerator(radius=2,fpSize=1024)",
            "workerVersion": WORKER_VERSION,
            "provider": "nvMolKit",
            "runtime": runtime,
            "fingerprint": [int(bit) for bit in vector],
        })
        outputs.append(output)
    return outputs


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check", action="store_true", help="validate JSONL contract; never import optional runtime")
    mode.add_argument("--dry-run", action="store_true", help="validate input and report counts without computing")
    mode.add_argument("--runtime", action="store_true", help="explicitly execute the nvMolKit GPU fingerprint operation")
    args = parser.parse_args(argv)
    try:
        rows = read_jsonl(sys.stdin)
        if args.check:
            report = {"ok": True, "inputSchema": INPUT_SCHEMA, "outputSchema": OUTPUT_SCHEMA, "records": len(rows), "runtimeChecked": False}
        elif args.dry_run:
            report = {"ok": True, "status": "validated_only", "records": len(rows), "wouldProduce": OUTPUT_SCHEMA, "computed": False}
        else:
            try:
                outputs = runtime_records(rows)
            except Exception:
                raise RuntimeError("nvMolKit runtime failed; verify dependencies, CUDA and molecule syntax.") from None
            for output in outputs:
                print(json.dumps(output, sort_keys=True, separators=(",", ":")))
            return 0
        print(json.dumps(report, sort_keys=True, separators=(",", ":")))
        return 0
    except (ContractError, RuntimeError) as error:
        # Error classes are fixed and messages never include record payloads.
        print(json.dumps({"ok": False, "error": str(error)}, separators=(",", ":")), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
