import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from worker import (
    ContractError,
    input_digest,
    runtime_records,
    INPUT_SCHEMA,
    OUTPUT_SCHEMA,
    MAX_RECORDS,
    read_jsonl,
    validate_output,
)


def input_record(identifier="sample-1", smiles="CCO", digest=None):
    return {"schema": INPUT_SCHEMA, "id": identifier, "smiles": smiles, "inputDigest": input_digest(smiles) if digest is None else digest}


def output_record():
    return {
        "schema": OUTPUT_SCHEMA,
        "id": "sample-1",
        "inputDigest": "a430d84680aabd0b",
        "method": "MorganFingerprintGenerator(radius=2,fpSize=1024)",
        "workerVersion": "1.0.0",
        "provider": "nvMolKit",
        "runtime": {"nvmolkit": "1.0", "torch": "2.0", "cudaDevice": "GPU"},
        "fingerprint": [0] * 32,
    }


class WorkerContractTests(unittest.TestCase):
    def test_digest_and_duplicate_json_keys(self):
        self.assertEqual(input_digest("hello"), "a430d84680aabd0b")
        with self.assertRaises(ContractError):
            read_jsonl(['{"schema":1,"schema":2}'])
        with self.assertRaises(ContractError):
            read_jsonl(['{"a":NaN}'])

    def test_runtime_boundary_with_mocked_modules(self):
        from types import SimpleNamespace
        from unittest.mock import patch
        torch = SimpleNamespace(cuda=SimpleNamespace(is_available=lambda: False))
        modules = {"torch": torch, "nvmolkit": SimpleNamespace(), "rdkit": SimpleNamespace(Chem=SimpleNamespace()), "nvmolkit.fingerprints": SimpleNamespace(MorganFingerprintGenerator=object)}
        with patch.dict(sys.modules, modules), self.assertRaisesRegex(RuntimeError, "CUDA"):
            runtime_records([input_record()])
        torch.cuda = SimpleNamespace(is_available=lambda: True, current_device=lambda: 0, get_device_name=lambda _: "Mock GPU")
        torch.__version__ = "mock"
        modules["rdkit"].Chem.MolFromSmiles = lambda _: object()
        class Generator:
            def __init__(self, **kwargs):
                assert kwargs == {"radius": 2, "fpSize": 1024}
            def GetFingerprints(self, molecules):
                return SimpleNamespace(numpy=lambda: [[0] * 32 for _ in molecules])
        modules["nvmolkit.fingerprints"].MorganFingerprintGenerator = Generator
        with patch.dict(sys.modules, modules):
            outputs = runtime_records([input_record()])
            self.assertEqual(outputs[0]["inputDigest"], input_digest("CCO"))
            self.assertEqual(len(outputs[0]["fingerprint"]), 32)
            modules["rdkit"].Chem.MolFromSmiles = lambda _: None
            with self.assertRaisesRegex(RuntimeError, "RDKit"):
                runtime_records([input_record()])

    def test_reads_bounded_jsonl_and_rejects_duplicate_ids(self):
        rows = read_jsonl([json.dumps(input_record()) + "\n", json.dumps(input_record("sample-2"))])
        self.assertEqual(len(rows), 2)
        with self.assertRaises(ContractError):
            read_jsonl([json.dumps(input_record()) + "\n", json.dumps(input_record())])

    def test_rejects_unknown_fields_versions_invalid_values_and_large_batches(self):
        for bad in (
            {**input_record(), "extra": True},
            {**input_record(), "schema": "lumenfold.source/v2"},
            {**input_record(), "smiles": ""},
            {**input_record(), "smiles": "\ud800"},
            {**input_record(), "smiles": "C C"},
            {**input_record(), "inputDigest": "not-a-digest"},
            input_record(digest="a" * 16),
            {**input_record(), "id": "../unsafe"},
        ):
            with self.subTest(bad=bad), self.assertRaises(ContractError):
                read_jsonl([json.dumps(bad)])
        with self.assertRaises(ContractError):
            read_jsonl([json.dumps(input_record()) + "\n"] * (MAX_RECORDS + 1))
        with self.assertRaises(ContractError):
            read_jsonl([json.dumps(input_record(smiles="C" * 257))])

    def test_output_contract_bounds_shape_and_provenance(self):
        self.assertEqual(validate_output(output_record())["provider"], "nvMolKit")
        invalid = output_record()
        invalid["fingerprint"] = [0] * 33
        with self.assertRaises(ContractError):
            validate_output(invalid)
        invalid = output_record()
        invalid["runtime"]["cudaDevice"] = ""
        with self.assertRaises(ContractError):
            validate_output(invalid)

    def test_check_and_dry_run_do_not_import_nvMolKit_or_claim_computation(self):
        worker_path = Path(__file__).with_name("worker.py")
        with tempfile.TemporaryDirectory() as temp_dir:
            for module in ("nvmolkit", "torch", "rdkit"):
                Path(temp_dir, module + ".py").write_text("raise AssertionError('unexpected runtime import')\n")
            env = dict(os.environ, PYTHONPATH=temp_dir)
            payload = json.dumps(input_record()) + "\n"
            for mode in ("--check", "--dry-run"):
                result = subprocess.run(
                    [sys.executable, str(worker_path), mode], input=payload, text=True,
                    capture_output=True, env=env, check=False,
                )
                self.assertEqual(result.returncode, 0, result.stderr)
                report = json.loads(result.stdout)
                self.assertTrue(report["ok"])
                if mode == "--check":
                    self.assertFalse(report["runtimeChecked"])
                else:
                    self.assertFalse(report["computed"])
                    self.assertEqual(report["status"], "validated_only")


if __name__ == "__main__":
    unittest.main()
