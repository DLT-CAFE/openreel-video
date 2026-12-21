// DLT Cafe: fields upstream handlers read that their input schemas do not list. Found by recording
// which argument fields each handler reads across the agent test suite (Dec 2026). The executor
// accepts these on top of the schema so the unknown-field check does not break working calls.
export const EXTRA_ACCEPTED_FIELDS: Readonly<Record<string, readonly string[]>> = {
  add_creation_camera_module: ["includeTags", "planeAxis"],
  add_creation_decal: ["planeAxis"],
  add_creation_light_sweep: ["includeTags", "planeAxis"],
  add_creation_product_internals: ["batteryCornerRadius", "batteryMetalness", "batteryName", "batteryRoughness", "boardCornerRadius", "boardMetalness", "boardName", "boardRoughness", "chipCornerRadius", "chipMetalness", "chipRoughness", "connectorCornerRadius", "connectorMetalness", "connectorRoughness", "includeTags", "planeAxis", "screwMetalness", "screwRoughness", "thermalCornerRadius", "thermalMetalness", "thermalRoughness"],
  add_creation_scene_object: ["position", "rotation", "scale"],
  add_creation_screen_stack: ["includeTags", "planeAxis"],
  add_creation_ui_panel: ["planeAxis"],
  add_scene_object: ["assetId", "assetKind", "assetName", "emissiveIntensity", "environment", "key", "materialId", "materialModel", "materialName", "objectId", "parentId", "parentKey", "partId", "position", "rotation", "scale", "seed", "selectable", "tags", "visible"],
  add_track: ["mode", "name", "role", "trackId"],
  add_video_effect: ["effectId", "enabled", "index"],
  animate_scene_camera: ["focusDistance", "mode", "orbit"],
  duplicate_track: ["itemIdMap", "trackId", "transitionIdMap"],
  recover_motion_scene3d_to_creation: ["camera", "environment", "groundShadow", "lights", "room"],
  render_creation_preview: ["quality"],
  set_creation_object_geometry: ["environment"],
  set_model_animation: ["animation", "assetKind", "assetName", "environment"],
};
