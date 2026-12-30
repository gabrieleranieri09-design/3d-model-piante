import bpy
import os
from mathutils import Vector

# Lista esatta dei pack da dividere (senza estensione .glb)
TARGET_PACKS = [
    "source",
    "low_poly_trees_free",
    "optimized_potted_plants",
    "plants_saplings",
    "stylized_plants_in_pots_fbx",
    "WildBerriesFree_Catalog",
    "WildBerriesFree_Showcase",
]

MODELS_DIR = os.path.abspath("models")
OUTPUT_DIR = os.path.abspath("models_split")

SKIP_PARENTS = {
    "sketchfab_model",
    "root",
    "rootnode",
    "gltf_scenerootnode",
    "scene",
}

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def get_groups():
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    if len(meshes) <= 1:
        return {}

    groups = {}
    for m in meshes:
        curr = m
        while curr.parent and curr.parent.name.lower() not in SKIP_PARENTS:
            curr = curr.parent
        groups.setdefault(curr.name, []).append(m)

    # Se tutto finisce sotto un unico nodo padre, dividi per singola mesh
    if len(groups) <= 1:
        groups = {m.name: [m] for m in meshes}

    return groups

def center_group_at_origin(objs):
    """Calcola la bounding box mondiale del gruppo e lo porta con base a Z=0 (che in glTF diventa Y=0)."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    min_v = Vector((float("inf"), float("inf"), float("inf")))
    max_v = Vector((float("-inf"), float("-inf"), float("-inf")))

    for obj in objs:
        eval_obj = obj.evaluated_get(depsgraph)
        for corner in eval_obj.bound_box:
            world_c = eval_obj.matrix_world @ Vector(corner)
            min_v.x = min(min_v.x, world_c.x)
            min_v.y = min(min_v.y, world_c.y)
            min_v.z = min(min_v.z, world_c.z)
            max_v.x = max(max_v.x, world_c.x)
            max_v.y = max(max_v.y, world_c.y)
            max_v.z = max(max_v.z, world_c.z)

    offset = Vector((
        -(min_v.x + max_v.x) / 2.0,
        -(min_v.y + max_v.y) / 2.0,
        -min_v.z,
    ))

    # Sposta solo gli oggetti radice della selezione per non raddoppiare lo spostamento
    obj_set = set(objs)
    roots = [o for o in objs if o.parent not in obj_set]
    for r in roots:
        r.location += offset

    bpy.context.view_layer.update()

def sanitize_name(name):
    return "".join(c if c.isalnum() or c in ("_", "-") else "_" for c in name).strip("_")

def process_pack(pack_name):
    input_path = os.path.join(MODELS_DIR, f"{pack_name}.glb")
    if not os.path.exists(input_path):
        print(f"MANCANTE: {input_path}")
        return

    clear_scene()
    bpy.ops.import_scene.gltf(filepath=input_path)

    groups = get_groups()
    if len(groups) <= 1:
        print(f"SKIP (1 solo gruppo): {pack_name}")
        return

    out_folder = os.path.join(OUTPUT_DIR, pack_name)
    os.makedirs(out_folder, exist_ok=True)

    for idx, (gname, objs) in enumerate(groups.items(), start=1):
        # Duplica in memoria logica senza perdere le altre piante?
        # Più pulito: reimportiamo o salviamo la posizione originale, ma per sicurezza spostiamo e ripristiniamo.
        orig_locs = [(o, o.location.copy()) for o in objs]
        center_group_at_origin(objs)

        bpy.ops.object.select_all(action="DESELECT")
        for obj in objs:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]

        safe_g = sanitize_name(gname) or f"part{idx}"
        out_path = os.path.join(out_folder, f"{pack_name}__{safe_g}.glb")
        bpy.ops.export_scene.gltf(
            filepath=out_path,
            use_selection=True,
            export_format="GLB",
            export_apply=True,
        )

        # Ripristina posizione originale
        for o, loc in orig_locs:
            o.location = loc

        print(f"OK -> {out_path}")

if __name__ == "__main__":
    for pack in TARGET_PACKS:
        print(f"\n=== Processo: {pack} ===")
        process_pack(pack)
    print("\nFinito!")
