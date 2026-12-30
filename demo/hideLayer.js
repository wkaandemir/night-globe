// Hata ayiklama: ?hide=atmo|sprite ile bir katmani gizle. Lazy parca: cekirdek gzip'e girmez.
export function hideLayer(earth, hide) {
  earth.scene.traverse((o) => {
    if (hide === 'atmo' && o.material?.side === 1 && o.material?.blending === 2) o.visible = false;
    if (hide === 'sprite' && o.userData.flare) o.visible = false;
  });
  earth.render();
}
