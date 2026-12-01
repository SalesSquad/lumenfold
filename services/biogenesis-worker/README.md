# Optional nvMolKit worker contract

This worker is a separate, explicitly invoked batch boundary. It accepts
newline-delimited JSON on standard input. Validation and `--dry-run` use only
Python's standard library and do not import, probe, install, or execute
nvMolKit. `--runtime` is the only mode that imports RDKit, CUDA-enabled PyTorch,
and nvMolKit and runs Morgan fingerprints. There is no CPU fallback.

Each input line has exactly this shape:

```json
{"schema":"lumenfold.biogenesis.worker-input/v1","id":"sample-1","smiles":"CCO","inputDigest":"0b783019aa3ace44"}
```

`inputDigest` is the source contract's 16-character FNV-1a digest over the exact raw SMILES UTF-8 bytes. The worker recomputes it and rejects a mismatch. It is copied
through as provenance; the worker does not claim it authenticates or validates
the chemistry. IDs must be unique. At most 1,000 records, 8,192 UTF-8 bytes per
line, and 256 characters per SMILES are accepted. Input fields are exact and
extra fields are rejected.

Runtime emits one `lumenfold.biogenesis.worker-output/v1` record per molecule.
It includes the copied input digest, exact Morgan operation, worker/provider
identity, nvMolKit/PyTorch/CUDA device versions, and the 1024-bit packed
fingerprint returned by nvMolKit. Runtime requires RDKit, nvMolKit, a CUDA 12.x
compatible NVIDIA driver, CUDA-enabled PyTorch, and a compute capability 7.0+
GPU. No live NVIDIA inference or GPU execution is claimed by this implementation. The worker does not install dependencies, download
weights, start containers, or contact a service.

```sh
python3 services/biogenesis-worker/worker.py --check < input.jsonl
python3 services/biogenesis-worker/worker.py --dry-run < input.jsonl
# Only in a separately provisioned and authorized GPU runtime:
python3 services/biogenesis-worker/worker.py --runtime < input.jsonl > output.jsonl
(cd services/biogenesis-worker && python3 -m unittest test_worker)
```

`--check` validates the input and reports its contract without probing the
runtime. `--dry-run` reports validated counts with `computed:false`; it emits no
synthetic molecule or fingerprint output. A successful dry-run is not evidence
of CUDA, nvMolKit, GPU availability, biological validity, molecular activity,
binding affinity, or scientific qualification.
