"""Headless Blender consumer of a locally generated, digest-pinned USDA fixture."""
import hashlib
import json
import math
from pathlib import Path
import sys
import bpy
from pxr import Usd, UsdGeom

def need(ok, message):
    if not ok:
        raise ValueError(message)

def close_vector(a, b):
    return len(a) == len(b) and all(math.isfinite(x) and math.isclose(x,y,rel_tol=1e-6,abs_tol=1e-6) for x,y in zip(a,b))

def inspect(path, expected):
    raw = path.read_bytes()
    need(len(raw) <= 4*1024*1024 and hashlib.sha256(raw).hexdigest() == expected, "source artifact digest mismatch")
    stage = Usd.Stage.Open(str(path), load=Usd.Stage.LoadNone)
    need(stage is not None, "USD stage could not open")
    root = stage.GetDefaultPrim()
    need(root and str(root.GetPath()) == "/LumenfoldBioGenesis", "default prim mismatch")
    need(UsdGeom.GetStageUpAxis(stage) == "Y" and UsdGeom.GetStageMetersPerUnit(stage) == 1e-10, "stage units or axis mismatch")
    need(all(layer.anonymous or layer == stage.GetRootLayer() for layer in stage.GetUsedLayers()), "external layer present")
    instancers = [UsdGeom.PointInstancer(p) for p in stage.Traverse() if p.IsA(UsdGeom.PointInstancer)]
    curves = [UsdGeom.BasisCurves(p) for p in stage.Traverse() if p.IsA(UsdGeom.BasisCurves)]
    need(1 <= len(instancers) <= 4096 and len(curves) <= 1, "unexpected USD geometry")
    source_nodes = root.GetAttribute("lumenfold:nodeCount").Get()
    source_edges = root.GetAttribute("lumenfold:edgeCount").Get()
    need(type(source_nodes) is int and 1 <= source_nodes <= 4096 and type(source_edges) is int and 0 <= source_edges <= 16384, "source counts invalid")
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    result = bpy.ops.wm.usd_import(filepath=str(path), apply_unit_conversion_scale=False)
    need(result == {"FINISHED"}, "Blender import failed")
    objects = bpy.context.scene.objects
    atom_count = 0
    prototype_count = 0
    for inst in instancers:
        prim = inst.GetPrim()
        name = prim.GetName()
        positions = inst.GetPositionsAttr().Get()
        targets = inst.GetPrototypesRel().GetTargets()
        indices = inst.GetProtoIndicesAttr().Get()
        need(len(targets) == 1 and len(positions) == len(indices) and all(i==0 for i in indices), "prototype topology invalid")
        proto = stage.GetPrimAtPath(targets[0])
        need(proto and proto.IsA(UsdGeom.Sphere), "missing sphere prototype")
        transforms = inst.ComputeInstanceTransformsAtTime(Usd.TimeCode.Default(),Usd.TimeCode.Default())
        need(len(transforms) == len(positions) and all(close_vector(m.ExtractTranslation(),p) for m,p in zip(transforms,positions)), "USD instance transform mismatch")
        obj = objects.get(name)
        need(obj and obj.type == "POINTCLOUD" and len(obj.data.points) == len(positions), "Blender point count mismatch")
        need(all(close_vector(p.co,q) for p,q in zip(obj.data.points,positions)), "Blender local point positions mismatch")
        need(any(m.type=="NODES" and m.node_group and any(n.bl_idname=="GeometryNodeInstanceOnPoints" for n in m.node_group.nodes) for m in obj.modifiers), "Blender instancing modifier missing")
        imported = objects.get(proto.GetName())
        need(imported and imported.type == "MESH" and len(imported.data.vertices)>0, "Blender prototype mesh missing")
        atom_count += len(positions)
        prototype_count += 1
    bond_count = 0
    if curves:
        curve = curves[0]
        counts = curve.GetCurveVertexCountsAttr().Get()
        points = curve.GetPointsAttr().Get()
        order = curve.GetPrim().GetAttribute("primvars:lumenfold:bondOrder").Get()
        need(all(c==2 for c in counts) and len(points)==2*len(counts) and len(order)==len(counts), "USD bond topology mismatch")
        obj = objects.get(curve.GetPrim().GetName())
        need(obj and obj.type=="CURVES" and len(obj.data.curves)==len(counts) and len(obj.data.points)==len(points), "Blender curve topology mismatch")
        need(all(close_vector(p.position,q) for p,q in zip(obj.data.points,points)), "Blender local bond positions mismatch")
        attr = obj.data.attributes.get("lumenfold:bondOrder")
        need(attr and attr.domain=="CURVE" and len(attr.data)==len(order) and all(math.isclose(a.value,b,abs_tol=1e-6) for a,b in zip(attr.data,order)), "Blender bond order mismatch")
        bond_count = len(counts)
    need(atom_count==source_nodes and bond_count==source_edges, "source count mismatch")
    need(sum(o.type=="POINTCLOUD" for o in objects)==len(instancers) and sum(o.type=="CURVES" for o in objects)==len(curves), "unexpected imported geometry")
    return {"schema":"lumenfold.blender-consumer/v1","sha256":expected,"blender":bpy.app.version_string,
            "openusd":".".join(map(str,Usd.GetVersion())),"atoms":atom_count,"bonds":bond_count,
            "prototypes":prototype_count,"localGeometryVerified":True,"unitConversionApplied":False,
            "rendered":False,"scientificProof":False}

if __name__=="__main__":
    args = sys.argv[sys.argv.index("--")+1:]
    need(len(args)==2, "expected fixture path and sha256")
    print("LUMENFOLD_CONSUMER="+json.dumps(inspect(Path(args[0]),args[1]),sort_keys=True),flush=True)
