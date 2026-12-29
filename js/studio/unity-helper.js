// Use one shared Editor command regardless of the number of exported models.
// Importing assets only registers this menu item. Creation requires a click.
export function unityHelper() {
  return `// Fileply for Unity 6. Keep one copy in Assets/Editor/FileplyPrefab.cs.
// Import the GLBs with glTFast. Select Model_LOD0.glb in the Project window,
// then choose Assets > Fileply > Create Prefab. Keep the GLBs beside the prefab.
#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace Fileply.EditorTools
{
    internal static class FileplyPrefab
    {
        const string Menu = "Assets/Fileply/Create Prefab";
        const string First = "/Model_LOD0.glb";

        [MenuItem(Menu, true)]
        static bool CanCreate()
        {
            if (EditorApplication.isPlayingOrWillChangePlaymode || !Selection.activeObject) return false;
            var path = AssetDatabase.GetAssetPath(Selection.activeObject);
            return path.StartsWith("Assets/", StringComparison.Ordinal)
                && path.EndsWith(First, StringComparison.OrdinalIgnoreCase);
        }

        static GameObject Imported(string path)
        {
            var model = AssetDatabase.LoadAssetAtPath<GameObject>(path);
            if (!model)
                throw new InvalidOperationException("Finish importing " + path + " as a glTFast prefab first.");
            return model;
        }

        [MenuItem(Menu)]
        static void Create()
        {
            if (!CanCreate()) return;
            var path = AssetDatabase.GetAssetPath(Selection.activeObject);
            var folder = path.Substring(0, path.Length - First.Length);
            // Keep temporary instances out of the user's open scenes.
            var scene = EditorSceneManager.NewPreviewScene();
            try
            {
                var root = ObjectFactory.CreateGameObject(scene, HideFlags.None, "Model");
                var levels = new List<Renderer[]>();
                for (int i = 0; i <= 3; ++i)
                {
                    var source = folder + "/Model_LOD" + i + ".glb";
                    if (i > 0 && !File.Exists(source)) continue;
                    if (i != levels.Count)
                        throw new InvalidOperationException("Missing Model_LOD" + levels.Count + ".glb");
                    var model = PrefabUtility.InstantiatePrefab(Imported(source), scene) as GameObject;
                    if (!model) throw new InvalidOperationException("Cannot instantiate " + source);
                    model.transform.SetParent(root.transform, false);
                    model.name = "LOD" + i;
                    var renderers = model.GetComponentsInChildren<Renderer>(true);
                    if (renderers.Length == 0)
                        throw new InvalidOperationException("No renderers found in " + source);
                    levels.Add(renderers);
                }

                if (levels.Count > 1)
                {
                    var lods = new LOD[levels.Count];
                    float[] thresholds = { 0.50f, 0.20f, 0.08f };
                    for (int i = 0; i < lods.Length; ++i)
                        lods[i] = new LOD(i == lods.Length - 1 ? 0.01f : thresholds[i], levels[i]);
                    var group = root.AddComponent<LODGroup>();
                    group.SetLODs(lods);
                    group.RecalculateBounds();
                }

                var collision = folder + "/Collider.glb";
                if (File.Exists(collision))
                {
                    // Fileply bakes the pivot and scale into the hull vertices.
                    // Reference the imported mesh without displaying its renderer.
                    var filters = Imported(collision).GetComponentsInChildren<MeshFilter>(true);
                    if (filters.Length != 1 || !filters[0].sharedMesh)
                        throw new InvalidOperationException("Collider.glb needs one convex mesh.");
                    var collider = root.AddComponent<MeshCollider>();
                    collider.convex = true;
                    collider.sharedMesh = filters[0].sharedMesh;
                }

                var output = AssetDatabase.GenerateUniqueAssetPath(folder + "/Model.prefab");
                if (File.Exists(output) || File.Exists(output + ".meta") || Directory.Exists(output))
                    throw new IOException("A file already exists at " + output);
                var prefab = PrefabUtility.SaveAsPrefabAsset(root, output, out bool saved);
                if (!saved) throw new IOException("Could not save " + output);
                Selection.activeObject = prefab;
                EditorGUIUtility.PingObject(prefab);
            }
            catch (Exception error)
            {
                EditorUtility.DisplayDialog("Fileply", error.Message, "OK");
            }
            finally
            {
                EditorSceneManager.ClosePreviewScene(scene);
            }
        }
    }
}
#endif
`;
}
