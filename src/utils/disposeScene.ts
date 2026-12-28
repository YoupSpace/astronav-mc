import type { Material, Mesh, Scene } from 'three';

export function disposeScene(scene: Scene) {
  scene.traverse(object => {
    const mesh = object as Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material as Material | Material[] | undefined;
    (Array.isArray(material) ? material : material ? [material] : []).forEach(m => m.dispose());
  });
}
