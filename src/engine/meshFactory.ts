import { Mesh, type GraphicsDevice } from 'playcanvas';
import type { HeightField } from '../domain/heightfield/types';

export interface GridMeshData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  resolution: number;
}

/** 由高程场生成置换网格数据（仅在地形修订时重建，拖拽期间不触碰）。 */
export function buildGridData(hf: HeightField, segments: number): GridMeshData {
  const vertexCount = (segments + 1) * (segments + 1);
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const { minX, maxX, minZ, maxZ } = hf.bounds;

  let vi = 0;
  for (let iz = 0; iz <= segments; iz++) {
    const z = minZ + ((maxZ - minZ) * iz) / segments;
    for (let ix = 0; ix <= segments; ix++) {
      const x = minX + ((maxX - minX) * ix) / segments;
      const y = hf.height(x, z);
      const n = hf.normal(x, z);
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = y;
      positions[vi * 3 + 2] = z;
      normals[vi * 3] = n[0];
      normals[vi * 3 + 1] = n[1];
      normals[vi * 3 + 2] = n[2];
      uvs[vi * 2] = ix / segments;
      uvs[vi * 2 + 1] = iz / segments;
      vi++;
    }
  }

  const indices = new Uint32Array(segments * segments * 6);
  let ii = 0;
  for (let iz = 0; iz < segments; iz++) {
    for (let ix = 0; ix < segments; ix++) {
      const a = iz * (segments + 1) + ix;
      const b = a + 1;
      const c = a + segments + 1;
      const d = c + 1;
      indices[ii++] = a;
      indices[ii++] = c;
      indices[ii++] = b;
      indices[ii++] = b;
      indices[ii++] = c;
      indices[ii++] = d;
    }
  }
  return { positions, normals, uvs, indices, resolution: segments };
}

/** 用 Mesh 高级构建器上传网格（引擎内部负责缓冲创建）。 */
export function createGridMesh(device: GraphicsDevice, data: GridMeshData): Mesh {
  const mesh = new Mesh(device);
  mesh.setPositions(data.positions);
  mesh.setNormals(data.normals);
  mesh.setUvs(0, data.uvs);
  mesh.setIndices(data.indices);
  mesh.update();
  return mesh;
}
