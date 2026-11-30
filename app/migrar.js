// Traz os dados do endereço antigo (bwernerdev.github.io) para este. O navegador
// separa os dados por endereço, então o antigo abre numa janela e manda tudo
// por postMessage. Só aparece no endereço novo.
(() => {
  const ANTIGO = "https://bwernerdev.github.io";
  const NOVO = "https://controladoria-cds.github.io";
  const botao = document.getElementById("botao-migrar");
  if (!botao) return;
  if (location.origin !== NOVO) { botao.hidden = true; return; }
  botao.hidden = false;

  botao.addEventListener("click", () => {
    if (!confirm("Trazer os dados do endereço antigo? Isso substitui o que já está salvo aqui.")) return;
    const janela = window.open(ANTIGO + "/boletim-cds/migrar.html", "migrar-boletim", "width=420,height=320");
    if (!janela) { alert("O navegador bloqueou a janela. Libere pop-ups para este site e tente de novo."); return; }

    const limite = setTimeout(() => {
      window.removeEventListener("message", ouvir);
      alert("Não recebi os dados do endereço antigo. Tente de novo.");
    }, 15000);

    async function ouvir(ev) {
      if (ev.origin !== ANTIGO || ev.source !== janela) return;
      const d = ev.data;
      if (!d || d.tipo !== "boletim-cds:dados" || typeof d.dados !== "object") return;
      clearTimeout(limite);
      window.removeEventListener("message", ouvir);
      let n = 0;
      for (const [chave, valor] of Object.entries(d.dados || {})) {
        if (await Armazenamento.gravar(chave, valor)) n++;
      }
      try { if (d.tema) localStorage.setItem("boletim-cds:tema", d.tema); } catch (e) { /* anônima */ }
      try { janela.close(); } catch (e) { /* já fechada */ }
      alert(n ? `Pronto: ${n} itens trazidos. A página vai recarregar.` : "O endereço antigo não tinha dados para trazer.");
      if (n) location.reload();
    }
    window.addEventListener("message", ouvir);
  });
})();
