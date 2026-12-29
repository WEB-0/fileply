// One synthetic tetrahedron across four formats, with unequal sides to reveal axis swaps.
const coordinates = [0,0,0, 2,0,0, 0,3,0, 0,0,4];
const indices = [0,2,1, 0,1,3, 0,3,2, 1,2,3];

const bim = Buffer.from(JSON.stringify({
  schema_version:'1.1.0', info:{}, meshes:[{ mesh_id:7, coordinates, indices }],
  elements:[{
    mesh_id:7, type:'Tetrahedron', info:{}, guid:'00000000-0000-4000-8000-000000000001',
    vector:{ x:5, y:0, z:1 }, rotation:{ qx:0, qy:0, qz:0, qw:1 },
    color:{ r:56, g:126, b:188, a:255 },
  }],
}));

// Bind a real material so the viewer must intercept the external texture lookup.
const dae = Buffer.from(`<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset><unit name="centimeter" meter="0.01"/><up_axis>Y_UP</up_axis></asset>
  <library_images><image id="image"><init_from>https://example.invalid/model-texture.png</init_from></image></library_images>
  <library_effects><effect id="paint"><profile_COMMON>
    <newparam sid="surface"><surface type="2D"><init_from>image</init_from></surface></newparam>
    <newparam sid="sampler"><sampler2D><source>surface</source></sampler2D></newparam>
    <technique sid="common"><lambert><diffuse><texture texture="sampler" texcoord="UV"/></diffuse></lambert></technique>
  </profile_COMMON></effect></library_effects>
  <library_materials><material id="mat"><instance_effect url="#paint"/></material></library_materials>
  <library_geometries><geometry id="shape"><mesh>
    <source id="pos"><float_array id="xyz" count="12">${coordinates.map(n => n * 100).join(' ')}</float_array>
      <technique_common><accessor source="#xyz" count="4" stride="3">
        <param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/>
      </accessor></technique_common>
    </source>
    <source id="uv"><float_array id="st" count="8">0 0 1 0 0 1 1 1</float_array>
      <technique_common><accessor source="#st" count="4" stride="2">
        <param name="S" type="float"/><param name="T" type="float"/>
      </accessor></technique_common>
    </source>
    <vertices id="v"><input semantic="POSITION" source="#pos"/></vertices>
    <triangles material="coat" count="4"><input semantic="VERTEX" source="#v" offset="0"/>
      <input semantic="TEXCOORD" source="#uv" offset="0" set="0"/><p>${indices.join(' ')}</p>
    </triangles>
  </mesh></geometry></library_geometries>
  <library_visual_scenes><visual_scene id="scene"><node id="part"><instance_geometry url="#shape">
    <bind_material><technique_common><instance_material symbol="coat" target="#mat">
      <bind_vertex_input semantic="UV" input_semantic="TEXCOORD" input_set="0"/>
    </instance_material></technique_common></bind_material>
  </instance_geometry></node></visual_scene></library_visual_scenes>
  <scene><instance_visual_scene url="#scene"/></scene>
</COLLADA>`);

// FBX marks the final index of each polygon by its bitwise complement.
const fbx = Buffer.from(`; FBX 7.4.0 project file
FBXHeaderExtension:  {
\tFBXVersion: 7400
}
GlobalSettings:  {
\tProperties70:  {
\t\tP: "UnitScaleFactor", "double", "Number", "",2
\t}
}
Objects:  {
\tGeometry: 1, "Geometry::Shape", "Mesh" {
\t\tVertices: *12 {
\t\t\ta: ${coordinates.join(',')}
\t\t}
\t\tPolygonVertexIndex: *12 {
\t\t\ta: ${indices.map((n, i) => i % 3 === 2 ? ~n : n).join(',')}
\t\t}
\t}
\tModel: 2, "Model::Shape", "Mesh" {
\t\tVersion: 232
\t}
}
Connections:  {
\tC: "OO",1,2
\tC: "OO",2,0
}
`);

function chunk(id, ...parts) {
  const data = Buffer.concat([Buffer.alloc(6), ...parts]);
  data.writeUInt16LE(id);
  data.writeUInt32LE(data.length, 2);
  return data;
}
const vertices = Buffer.alloc(2 + 4 * coordinates.length);
vertices.writeUInt16LE(coordinates.length / 3);
coordinates.forEach((value, i) => vertices.writeFloatLE(value, 2 + i * 4));
const faces = Buffer.alloc(2 + 8 * indices.length / 3);
faces.writeUInt16LE(indices.length / 3);
indices.forEach((index, i) => faces.writeUInt16LE(index, 2 + Math.floor(i / 3) * 8 + i % 3 * 2));
const mesh = chunk(0x4100, chunk(0x4110, vertices), chunk(0x4120, faces));
const tds = chunk(0x4d4d, chunk(0x3d3d, chunk(0x4000, Buffer.from('Shape\0'), mesh)));

module.exports = { dae, fbx, '3ds':tds, bim };
