// So sánh hai danh sách đoạn văn, hiện kết quả vào #kq: chữ bỏ đi trong <del>, chữ thêm vào trong <ins> (cần diff.min.js)
const chuanDoan = ds => ds.map(d => d.normalize('NFC').replace(/[\s\u00a0]+/g, ' ').trim()).filter(Boolean);
const DAU_MA = { them: 'ins', bo: 'del' };
function soSanh(cu, moi) {
  const a = chuanDoan(cu), b = chuanDoan(moi), khoi = Diff.diffArrays(a, b, { timeout: 15000 }), ra = [];
  if (!khoi) throw new Error('Hai văn bản quá dài và khác nhau quá nhiều, không so sánh được.');
  let cho = 0;
  const danh = (chu, k) => `<${DAU_MA[k]}>${thoat(chu)}</${DAU_MA[k]}>`, giuNguyen = [];
  const xaGiu = cuoi => {   // đoạn giống nhau: chỉ hiện 1 đoạn sát chỗ khác, còn lại gom vào một dòng bấm để mở
    const g = giuNguyen.splice(0), dau = ra.length ? 1 : 0, duoi = cuoi ? 0 : 1;
    if (g.length <= dau + duoi + 1) return ra.push(...g.map(d => `<p>${thoat(d)}</p>`));
    if (dau) ra.push(`<p>${thoat(g[0])}</p>`);
    ra.push(`<details><summary>${g.length - dau - duoi} đoạn giống nhau</summary>${g.slice(dau, g.length - duoi).map(d => `<p>${thoat(d)}</p>`).join('')}</details>`);
    if (duoi) ra.push(`<p>${thoat(g[g.length - 1])}</p>`);
  };
  for (let i = 0; i < khoi.length; i++) {
    const k = khoi[i];
    if (!k.added && !k.removed) { giuNguyen.push(...k.value); continue; }
    xaGiu(false);
    const sau = khoi[i + 1], bo = k.removed ? k.value : sau && sau.removed ? sau.value : [], them = k.added ? k.value : sau && sau.added ? sau.value : [];
    if (bo.length && them.length) i++;
    for (let j = 0; j < Math.max(bo.length, them.length); j++) {
      cho++;
      if (bo[j] == null) ra.push(`<p>${danh(them[j], 'them')}</p>`);
      else if (them[j] == null) ra.push(`<p>${danh(bo[j], 'bo')}</p>`);
      else ra.push(`<p>${Diff.diffWordsWithSpace(bo[j], them[j]).map(x => x.added ? danh(x.value, 'them') : x.removed ? danh(x.value, 'bo') : thoat(x.value)).join('')}</p>`);
    }
  }
  xaGiu(true);
  $('#khungKq').hidden = false;
  $('#tom').textContent = cho ? `Có ${cho} đoạn khác nhau` : 'Phần chữ giống nhau';
  $('#kq').innerHTML = cho ? ra.join('') : '<p>Phần chữ của hai bản giống nhau hoàn toàn.</p>';
}
const boKetQua = () => { $('#khungKq').hidden = true; $('#kq').textContent = ''; };
