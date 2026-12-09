// Editor do boletim: monta as seções, troca os marcadores de mês, recebe as
// colagens, salva tudo no navegador e gera o boletim final.

(() => {
  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho",
    "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const ZOOM_MIN = 0.3;
  const ZOOM_MAX = 1.5;

  const $ = (sel, raiz = document) => raiz.querySelector(sel);
  const $$ = (sel, raiz = document) => Array.from(raiz.querySelectorAll(sel));

  // ---------- Imagens fixas (logos, personagens, ilustrações) ----------

  // Cada imagem entra uma vez só, como fundo da classe .im-<nome> no
  // <style id="imagens-boletim">. A <img> leva só um SVG vazio com o tamanho
  // da imagem, para manter a proporção. Sem isso, o HTML gerado repetia a mesma
  // imagem em cada folha (os 3 logos aparecem 10 vezes): 1,6 MB em vez de 0,4 MB.
  const tamanhos = {};   // nome -> [largura, altura]
  function medirImagens() {
    return Promise.all(Object.entries(window.IMAGENS || {}).map(([nome, url]) => new Promise((ok) => {
      const el = new Image();
      el.onload = () => { tamanhos[nome] = [el.naturalWidth, el.naturalHeight]; ok(); };
      el.onerror = () => ok();
      el.src = url;
    })));
  }
  // <img> de uma imagem fixa. Se a imagem não foi medida, usa o próprio
  // arquivo como src (plano B: funciona, só não economiza).
  function img(nome, classe = "", atributos = "") {
    const url = (window.IMAGENS || {})[nome] || "";
    const t = tamanhos[nome];
    if (!t) return `<img class="${classe}" src="${url}" ${atributos}>`;
    const vazio = `<svg xmlns="http://www.w3.org/2000/svg" width="${t[0]}" height="${t[1]}"/>`;
    return `<img class="im im-${nome} ${classe}" src="data:image/svg+xml,${encodeURIComponent(vazio)}" ${atributos}>`;
  }
  // CSS com o fundo de cada imagem; "nomes" limita às usadas.
  function cssImagens(nomes = Object.keys(tamanhos)) {
    return nomes.filter((n) => tamanhos[n]).map((n) => `.im-${n}{background-image:url("${window.IMAGENS[n]}")}`).join("\n");
  }

  // ---------- Personagens: trocar imagem/nome, novos, quem fala ----------

  // Só o que o usuário mudou fica salvo (IndexedDB): estado.personagens (id ->
  // { nome?, imagem? }; ids novos levam os dois) e estado.falas (fala -> personagem).
  // aplicarPersonagens() refaz PERSONAGENS/IMAGENS a partir do padrão do conteudo.js.
  const PADRAO_PERSONAGENS = JSON.parse(JSON.stringify(window.PERSONAGENS));
  const PADRAO_IMAGENS = { ...window.IMAGENS };
  function aplicarPersonagens() {
    for (const id of Object.keys(PERSONAGENS)) if (!(id in PADRAO_PERSONAGENS)) delete PERSONAGENS[id];
    for (const id of Object.keys(window.IMAGENS)) if (!(id in PADRAO_IMAGENS)) delete window.IMAGENS[id];
    Object.assign(PERSONAGENS, JSON.parse(JSON.stringify(PADRAO_PERSONAGENS)));
    Object.assign(window.IMAGENS, PADRAO_IMAGENS);
    for (const [id, p] of Object.entries(estado.personagens)) {
      PERSONAGENS[id] = { nome: p.nome || (PADRAO_PERSONAGENS[id] || {}).nome || id };
      if (p.imagem) window.IMAGENS[id] = p.imagem;
    }
  }
  const personagemDe = (b) => (estado.falas[b.id] in PERSONAGENS ? estado.falas[b.id] : b.personagem);

  function barraBoneco(b, id) {
    const opcoes = Object.entries(PERSONAGENS)
      .map(([k, p]) => `<option value="${k}"${k === id ? " selected" : ""}>${Colar.escapar(p.nome)}</option>`).join("");
    return `<div class="boneco-barra so-editor" data-fala="${b.id}">
      <select data-boneco="trocar" title="Quem fala">${opcoes}</select>
      <button type="button" class="secundario" data-boneco="imagem" title="Trocar a imagem deste personagem">Imagem</button>
      <button type="button" class="secundario" data-boneco="nome" title="Renomear">Nome</button>
      <button type="button" class="secundario" data-boneco="novo" title="Adicionar personagem novo nesta fala">Novo</button>
      <button type="button" class="secundario" data-boneco="restaurar" title="Voltar ao personagem padrão">Padrão</button>
      <span class="boneco-forma">
        <button type="button" class="secundario" data-boneco="menos" title="Diminuir o boneco">A−</button>
        <button type="button" class="secundario" data-boneco="mais" title="Aumentar o boneco">A+</button>
        <button type="button" class="secundario" data-boneco="giro-esq" title="Girar para a esquerda">⟲</button>
        <button type="button" class="secundario" data-boneco="giro-dir" title="Girar para a direita">⟳</button>
        <button type="button" class="secundario" data-boneco="lado" title="Passar o boneco para o outro lado">⇄</button>
        <button type="button" class="secundario" data-boneco="forma-zero" title="Tamanho e giro originais">1:1</button>
      </span>
    </div>`;
  }

  const campoArquivo = document.createElement("input");
  campoArquivo.type = "file";
  campoArquivo.accept = "image/*";
  const escolherImagem = () => new Promise((ok) => {
    campoArquivo.onchange = () => { const f = campoArquivo.files[0]; campoArquivo.value = ""; ok(f); };
    campoArquivo.click();
  });

  const estiloPos = (chave) => {
    const p = estado.posicoes[chave];
    return p ? `translate:${p.x}cqi ${p.y}cqi;` : "";
  };
  const estiloDeco = (id) => {
    const d = estado.decos[id];
    return d ? `--esc:${d.e};--giro:${d.g}deg;--vis:${d.v};` : "";
  };
  // Ilustração de fundo (marca d'água): fica atrás do conteúdo, então os botões
  // dela ficam numa barrinha própria por cima, que acompanha a posição.
  const barraDeco = (id) => `<div class="deco-ajuste so-editor" data-deco-id="${id}" style="${estiloPos("d:" + id)}">
      <span class="deco-mover" title="Arraste para mover a ilustração de fundo (duplo clique volta ao lugar)">✥ fundo</span>
      <span class="deco-botoes">
        <button type="button" class="secundario" data-deco="menos" title="Diminuir">A−</button>
        <button type="button" class="secundario" data-deco="mais" title="Aumentar">A+</button>
        <button type="button" class="secundario" data-deco="giro-esq" title="Girar para a esquerda">⟲</button>
        <button type="button" class="secundario" data-deco="giro-dir" title="Girar para a direita">⟳</button>
        <button type="button" class="secundario" data-deco="olho" title="Mostrar ou esconder a ilustração">👁</button>
        <button type="button" class="secundario" data-deco="zero" title="Voltar ao original">1:1</button>
      </span>
    </div>`;

  async function ajustarDeco(acao, id) {
    const img = document.querySelector(`#secao-${id} .secao-deco`);
    const bar = document.querySelector(`#secao-${id} .deco-ajuste`);
    const d = estado.decos[id] || { e: 1, g: 0, v: 1 };
    if (acao === "mais") d.e = Math.min(4, Math.round((d.e + 0.15) * 100) / 100);
    else if (acao === "menos") d.e = Math.max(0.3, Math.round((d.e - 0.15) * 100) / 100);
    else if (acao === "giro-esq") d.g = Math.max(-180, d.g - 10);
    else if (acao === "giro-dir") d.g = Math.min(180, d.g + 10);
    else if (acao === "olho") d.v = d.v ? 0 : 1;
    else { d.e = 1; d.g = 0; d.v = 1; delete estado.posicoes["d:" + id]; img.style.translate = ""; bar.style.translate = ""; await Armazenamento.gravar("posicoes", estado.posicoes); }
    if (d.e === 1 && d.g === 0 && d.v === 1) delete estado.decos[id]; else estado.decos[id] = d;
    img.style.setProperty("--esc", d.e);
    img.style.setProperty("--giro", d.g + "deg");
    img.style.setProperty("--vis", d.v);
    await Armazenamento.gravar("decos", estado.decos);
  }

  const estiloCaixa = (id) => {
    const d = estado.caixas[id];
    return estiloPos(id) + (d ? `${d.l < 100 ? `--larg:${d.l}%;` : ""}${d.f !== 1 ? `--fonte:${d.f};` : ""}${d.a ? `--alt:${d.a};` : ""}` : "");
  };
  const ajusteCaixa = (id) => `<span class="caixa-ajuste so-editor">
      <button type="button" class="secundario" data-caixa="larg-menos" data-caixa-id="${id}" title="Caixa mais estreita">↔−</button>
      <button type="button" class="secundario" data-caixa="larg-mais" data-caixa-id="${id}" title="Caixa mais larga">↔+</button>
      <button type="button" class="secundario" data-caixa="letra-menos" data-caixa-id="${id}" title="Letra menor">A−</button>
      <button type="button" class="secundario" data-caixa="letra-mais" data-caixa-id="${id}" title="Letra maior">A+</button>
      <button type="button" class="secundario" data-caixa="zero" data-caixa-id="${id}" title="Tamanho original">1:1</button>
    </span>`;

  async function ajustarCaixa(acao, id) {
    const d = estado.caixas[id] || { l: 100, f: 1 };
    if (acao === "larg-menos") d.l = Math.max(30, d.l - 10);
    else if (acao === "larg-mais") d.l = Math.min(100, d.l + 10);
    else if (acao === "letra-menos") d.f = Math.max(0.6, Math.round((d.f - 0.05) * 100) / 100);
    else if (acao === "letra-mais") d.f = Math.min(1.8, Math.round((d.f + 0.05) * 100) / 100);
    else { d.l = 100; d.f = 1; delete d.a; }
    if (d.l === 100 && d.f === 1 && !d.a) delete estado.caixas[id]; else estado.caixas[id] = d;
    const el = document.querySelector(`[data-bloco="${id}"]`);
    el.style.removeProperty("--larg");
    el.style.removeProperty("--fonte");
    el.style.removeProperty("--alt");
    if (d.a) el.style.setProperty("--alt", d.a);
    if (d.l < 100) el.style.setProperty("--larg", d.l + "%");
    if (d.f !== 1) el.style.setProperty("--fonte", d.f);
    await Armazenamento.gravar("caixas", estado.caixas);
  }

  const ladoDe = (b) => estado.lados[b.id] || (b.lado === "dir" ? "dir" : "esq");

  const estiloBoneco = (fala) => {
    const d = estado.bonecos[fala];
    return d ? `;--esc:${d.e};--giro:${d.g}deg` : "";
  };

  async function formaBoneco(acao, fala) {
    const d = estado.bonecos[fala] || { e: 1, g: 0 };
    if (acao === "mais") d.e = Math.min(2.5, Math.round((d.e + 0.1) * 100) / 100);
    else if (acao === "menos") d.e = Math.max(0.4, Math.round((d.e - 0.1) * 100) / 100);
    else if (acao === "giro-esq") d.g = Math.max(-45, d.g - 5);
    else if (acao === "giro-dir") d.g = Math.min(45, d.g + 5);
    else { d.e = 1; d.g = 0; }
    if (d.e === 1 && d.g === 0) delete estado.bonecos[fala]; else estado.bonecos[fala] = d;
    const img = document.querySelector(`[data-fala="${fala}"]`).closest(".personagem").querySelector("img");
    img.style.setProperty("--esc", d.e);
    img.style.setProperty("--giro", d.g + "deg");
    await Armazenamento.gravar("bonecos", estado.bonecos);
  }

  // Rabicho dos textos sem boneco: sem, cima/baixo e direita/esquerda.
  const SETAS = ["", "cima-dir", "cima-esq", "baixo-dir", "baixo-esq", "lado-dir", "lado-esq"];
  const rotuloSeta = (b, seta) => "Rabicho: " + (seta ? seta.replace("-", " ") : b.tipo === "fala" ? "padrão" : "não");
  const botaoSeta = (b, seta) => `<button type="button" class="rabicho-btn so-editor" data-rabicho="${b.id}" title="Trocar o rabicho (ponta do balão)">${rotuloSeta(b, seta)}</button>`;
  const setaDe = (b) => (b.id in estado.setas ? estado.setas[b.id] : b.seta ? "cima-dir" : "");

  async function girarSeta(id) {
    const b = blocoPorId.get(id);
    // Balão com boneco ainda tem "nenhum" (o padrão aponta para o boneco).
    const ciclo = b.tipo === "fala" ? SETAS.concat("nenhum") : SETAS;
    const prox = ciclo[(ciclo.indexOf(setaDe(b)) + 1) % ciclo.length];
    estado.setas[id] = prox;
    await Armazenamento.gravar("setas", estado.setas);
    const el = document.querySelector(`[data-bloco="${id}"]`);
    el.classList.remove(...SETAS.concat("nenhum").filter(Boolean).map((x) => "seta-" + x));
    if (prox) el.classList.add("seta-" + prox);
    el.querySelector(".rabicho-btn").textContent = rotuloSeta(b, prox);
  }

  async function acaoBoneco(acao, fala, seletor) {
    if (["mais", "menos", "giro-esq", "giro-dir", "forma-zero"].includes(acao)) return formaBoneco(acao, fala);
    if (acao === "lado") {
      const b = blocoPorId.get(fala);
      estado.lados[fala] = ladoDe(b) === "dir" ? "esq" : "dir";
      await Armazenamento.gravar("lados", estado.lados);
      montar();
      return;
    }
    const b = blocoPorId.get(fala);
    const id = personagemDe(b);
    if (acao === "trocar") {
      if (seletor.value === b.personagem) delete estado.falas[fala]; else estado.falas[fala] = seletor.value;
    } else if (acao === "imagem" || acao === "novo") {
      const url = await Colar.doBoneco(await escolherImagem());
      if (!url) { avisar("Escolha um arquivo de imagem.", true); return; }
      if (acao === "imagem") {
        (estado.personagens[id] ||= {}).imagem = url;
      } else {
        const nome = (prompt("Nome do novo personagem:") || "").trim();
        if (!nome) return;
        const novo = "x" + Date.now().toString(36);
        estado.personagens[novo] = { nome, imagem: url };
        estado.falas[fala] = novo;
      }
    } else if (acao === "nome") {
      const nome = (prompt("Nome do personagem:", PERSONAGENS[id].nome) || "").trim();
      if (!nome) return;
      (estado.personagens[id] ||= {}).nome = nome;
    } else if (acao === "restaurar") {
      if (!(id in PADRAO_PERSONAGENS)) {
        if (!confirm(`Apagar o personagem "${PERSONAGENS[id].nome}"? As falas dele voltam ao padrão.`)) return;
        for (const [f, p] of Object.entries(estado.falas)) if (p === id) delete estado.falas[f];
      }
      delete estado.personagens[id];
      delete estado.falas[fala];
    }
    await Armazenamento.gravar("personagens", estado.personagens);
    await Armazenamento.gravar("falas", estado.falas);
    aplicarPersonagens();
    await medirImagens();
    $("#imagens-boletim").textContent = cssImagens();
    montar();
  }

  const estado = {
    personagens: {},   // id -> { nome?, imagem? } (alterados ou novos)
    falas: {},         // id da fala -> personagem escolhido
    decos: {},         // id da seção -> { e: escala, g: giro, v: 1 visível / 0 oculto } da ilustração de fundo
    posicoes: {},      // id do balão/texto (ou "p:"+fala, o boneco) -> { x, y } em cqi
    caixas: {},        // id do balão/texto -> { l: largura em %, f: escala da letra, a: altura mínima em cqi }
    lados: {},         // id da fala -> "dir" ou "esq" escolhido
    bonecos: {},       // id da fala -> { e: escala, g: giro em graus }
    setas: {},         // id do texto -> rabicho escolhido ("" = sem)
    ordem: {},         // id da seção -> ids dos blocos na ordem escolhida (só as seções mexidas)
    competencia: "",   // "2026-10"
    extracao: "",      // "2026-11-03"
    textos: {},        // id -> modelo alterado pelo usuário
    cores: {},         // variável CSS -> cor escolhida (só as diferentes do padrão)
    slots: {},         // id -> { html, tipo, zoom, competencia, quando }
  };

  // ---------- Datas e marcadores ----------

  function competenciaPadrao() {
    const hoje = new Date();
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }
  function hojeIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  const mesDoCalendario = () => hojeIso().slice(0, 7);   // "2026-11"
  const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  function marcadores() {
    const [ano, mm] = estado.competencia.split("-").map(Number);
    const mesAnt = mm === 1 ? 12 : mm - 1;
    const anoMesAnt = mm === 1 ? ano - 1 : ano;
    const mes = MESES[mm - 1];
    let dataExtracao = "";
    if (estado.extracao) {
      const [a, m, d] = estado.extracao.split("-");
      dataExtracao = `${d}/${m}/${a.slice(2)}`;
    }
    return {
      mes, Mes: maiuscula(mes), MES: mes.toUpperCase(), mm: String(mm).padStart(2, "0"),
      aa: String(ano).slice(2), ano: String(ano),
      aa_ant: String(ano - 1).slice(2), ano_ant: String(ano - 1), ano_prox: String(ano + 1),
      mes_ant: MESES[mesAnt - 1], Mes_ant: maiuscula(MESES[mesAnt - 1]),
      aa_mes_ant: String(anoMesAnt).slice(2),
      data_extracao: dataExtracao || "[data da extração]",
    };
  }

  // Cores prontas para trechos de texto: {cor:vermelho}trecho{/cor}.
  // Também aceita código, como {cor:#ff0000}trecho{/cor}.
  const CORES_TEXTO = {
    vermelho: "#c00000",
    verde: "#00873e",
    azul: "#1f4e9a",
    laranja: "#e46c0a",
    preto: "#222222",
    dourado: "#b07d00",
  };
  // Cores gerais do boletim (variáveis do CSS) que o usuário pode trocar.
  const CORES_GERAIS = {
    "--ouro-texto": { rotulo: "Texto dos balões", padrao: "#b07d00" },
    "--ouro-forte": { rotulo: "Negrito", padrao: "#7a5600" },
    "--ouro": { rotulo: "Título da folha e moldura", padrao: "#bf8f00" },
    "--tinta": { rotulo: "Borda dos balões", padrao: "#333333" },
  };

  // Modelo -> HTML: escapa, troca {marcadores}, **negrito**, {cor:x}cor{/cor},
  // pinta [pendências], quebra linhas.
  function renderizar(modelo, m = marcadores()) {
    return Colar.escapar(modelo)
      .replace(/\{(\w+)\}/g, (todo, chave) => (chave in m ? Colar.escapar(m[chave]) : todo))
      .replace(/\{cor:(#[0-9a-fA-F]{6}|[a-z]+)\}([\s\S]*?)\{\/cor\}/g, (todo, cor, trecho) => {
        const valor = cor.startsWith("#") ? cor : CORES_TEXTO[cor];
        return valor ? `<span style="color:${valor}">${trecho}</span>` : trecho;
      })
      .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
      .replace(/\[([^\]\n]+)\]/g, '<span class="pendente">$1</span>')
      .replace(/\n/g, "<br>");
  }
  const textoSimples = (modelo, m) => modelo.replace(/\{(\w+)\}/g, (t, c) => (c in m ? m[c] : t));

  // ---------- Montagem da página ----------

  // Agrupa as seções em folhas pelo número da página.
  const PAGINAS = [];
  for (const secao of SECOES) {
    const ultima = PAGINAS[PAGINAS.length - 1];
    if (ultima && ultima.numero === secao.pagina) ultima.secoes.push(secao);
    else PAGINAS.push({ numero: secao.pagina, secoes: [secao] });
  }
  // Nome da folha no índice: título da primeira seção que tem faixa, ou o
  // rótulo da primeira tabela.
  PAGINAS.forEach((pg) => {
    const comTitulo = pg.secoes.find((s) => s.titulo);
    const tabela = pg.secoes.flatMap((s) => s.blocos).find((b) => b.tipo === "tabela");
    pg.nome = comTitulo ? comTitulo.titulo : tabela ? tabela.rotulo : `Folha ${pg.numero}`;
    pg.tabelas = pg.secoes.flatMap((s) => s.blocos).filter((b) => b.tipo === "tabela");
  });

  function montar() {
    const raiz = $("#boletim");
    const m = marcadores();
    let contadorFala = 0;
    const atraso = () => `animation-delay:-${((contadorFala++ * 1.7) % 5).toFixed(1)}s`;
    raiz.innerHTML = PAGINAS.map((pg) => `
      <article class="pagina" id="folha-${pg.numero}">
        <span class="pagina-numero so-editor">Folha ${pg.numero} de ${PAGINAS.length}</span>
        <header class="pagina-topo">
          <div class="titulos" style="${estiloPos("h:" + pg.numero)}">
            <h1 data-marcador="${Colar.escapar(BOLETIM.titulo)}"></h1>
            <p>${Colar.escapar(BOLETIM.subtitulo)}</p>
            <p>${Colar.escapar(BOLETIM.area)}</p>
          </div>
          ${img("seara", "", 'alt="Seara"')}
          ${img("prevencao", "", 'alt="Prevenção de Perdas"')}
          ${img("controladoria", "", 'alt="Controladoria Administrativa CDs"')}
        </header>
        <div class="moldura">
          ${pg.secoes.map((s) => montarSecao(s, atraso)).join("")}
        </div>
        <div class="pagina-rodape">${editavel(blocoPorId.get("rodape"))}</div>
      </article>`).join("");
    atualizarMarcadores(m);
    atualizarProgresso();
  }

  // Blocos da seção na ordem escolhida pelo usuário (arrastar balão). Bloco que
  // não está em nenhuma lista salva (novo no conteudo.js) vai para o fim da sua seção.
  function blocosDe(secao) {
    const salva = estado.ordem[secao.id];
    const emAlguma = new Set(Object.values(estado.ordem).flat());
    if (!salva) return secao.blocos.filter((b) => !emAlguma.has(b.id));
    const lista = salva.map((id) => blocoPorId.get(id)).filter(Boolean);
    return lista.concat(secao.blocos.filter((b) => !emAlguma.has(b.id)));
  }

  function montarSecao(secao, atraso) {
    return `
      <section class="secao" id="secao-${secao.id}">
        ${secao.deco ? img(secao.deco, "secao-deco", `alt="" style="${estiloPos("d:" + secao.id)}${estiloDeco(secao.id)}"`) + barraDeco(secao.id) : ""}
        ${secao.titulo ? `<h2 class="faixa-titulo" style="${estiloPos("t:" + secao.id)}" title="Arraste para mover (duplo clique volta ao lugar)" data-marcador="${Colar.escapar(secao.titulo)}"></h2>` : ""}
        ${montarBlocos(blocosDe(secao), atraso)}
      </section>`;
  }

  // Duas tabelas "meia" seguidas viram um par lado a lado. Blocos depois de
  // uma fala ganham "depois-esq"/"depois-dir" para ficar ao lado de quem fala.
  function montarBlocos(blocos, atraso) {
    let html = "";
    let ladoFala = "";
    for (let i = 0; i < blocos.length; i++) {
      const b = blocos[i];
      const prox = blocos[i + 1];
      const depois = ladoFala ? `depois-${ladoFala}` : "";
      if (b.tipo === "fala") {
        ladoFala = ladoDe(b);
        html += montarBloco(b, atraso);
      } else if (b.largura === "meia" && prox && prox.largura === "meia") {
        html += `<div class="par ${depois}">${montarBloco(b, atraso)}${montarBloco(prox, atraso)}</div>`;
        i++;
      } else {
        html += montarBloco(b, atraso, depois);
      }
    }
    return html;
  }

  const alca = () => '<span class="alca-livre so-editor" title="Arraste para onde quiser (duplo clique volta ao lugar)" aria-label="Mover livremente">✥</span>'
    + '<span class="alca so-editor" draggable="true" title="Arrastar para mudar a ordem na folha" aria-label="Mudar a ordem">⇅</span>'
    + '<span class="redim so-editor" title="Arraste para aumentar ou diminuir a caixa (largura e altura)" aria-label="Redimensionar">⤡</span>';

  function montarBloco(b, atraso, classe = "") {
    if (b.tipo === "fala") {
      const id = personagemDe(b);
      return `
        <div class="fala ${ladoDe(b)}">
          <div class="personagem" style="${estiloPos("p:" + b.id)}">
            ${img(id, "", `alt="${Colar.escapar(PERSONAGENS[id].nome)}" style="${atraso()}${estiloBoneco(b.id)}" draggable="false"`)}
            ${barraBoneco(b, id)}
          </div>
          <div class="balao${setaDe(b) ? " seta-" + setaDe(b) : ""}" data-bloco="${b.id}" style="${estiloCaixa(b.id)}">${alca()}${ajusteCaixa(b.id)}${botaoSeta(b, setaDe(b))}${editavel(b)}</div>
        </div>`;
    }
    if (b.tipo === "texto") return (() => {
      const seta = setaDe(b);
      return `<div class="texto-livre ${classe}${seta ? " seta-" + seta : ""}" data-bloco="${b.id}" style="${estiloCaixa(b.id)}">${alca()}${ajusteCaixa(b.id)}${botaoSeta(b, seta)}${editavel(b)}</div>`;
    })();
    if (b.tipo === "link") {
      return `<div class="link-bloco" data-bloco="${b.id}" style="${estiloPos(b.id)}"><a class="link-intranet" href="${Colar.escapar(b.href)}" target="_blank" rel="noopener">${Colar.escapar(b.texto)}</a></div>`;
    }
    if (b.tipo === "tabela") {
      return `
        <figure class="slot ${classe}${b.limpar ? " limpar" : ""}" data-slot="${b.id}" data-bloco="${b.id}" style="${estiloCaixa(b.id)}" tabindex="0"
                aria-label="Quadro para colar: ${Colar.escapar(b.rotulo)}">
          ${alca()}
          <div class="slot-barra so-editor">
            <span class="slot-rotulo" data-marcador="${Colar.escapar(b.rotulo)}"></span>
            <span class="slot-status"></span>
            <button type="button" class="secundario" data-acao="colar">Colar</button>
            <button type="button" class="secundario" data-acao="menor" title="Diminuir">−</button>
            <button type="button" class="secundario" data-acao="maior" title="Aumentar">+</button>
            <button type="button" class="secundario" data-acao="ajustar" title="Caber na largura">Ajustar</button>
            <button type="button" class="secundario" data-acao="remover">Remover</button>
          </div>
          ${b.legenda ? `<div class="slot-legenda" style="${estiloPos("l:" + b.id)}" data-marcador="${Colar.escapar(b.legenda)}"></div>` : ""}
          <div class="slot-conteudo"></div>
        </figure>`;
    }
    return "";
  }

  function editavel(b) {
    return `
      <div class="editavel" data-texto="${b.id}" tabindex="0" title="Clique para editar"></div>
      <button type="button" class="restaurar so-editor" data-restaurar="${b.id}">Voltar ao texto padrão</button>`;
  }

  const blocoPorId = new Map();
  SECOES.forEach((s) => s.blocos.forEach((b) => b.id && blocoPorId.set(b.id, b)));
  // O rodapé é um texto só, igual em todas as folhas: editar um muda todos.
  blocoPorId.set("rodape", { id: "rodape", tipo: "rodape", texto: BOLETIM.rodape });
  const modeloDe = (id) => (id in estado.textos ? estado.textos[id] : blocoPorId.get(id).texto);

  function atualizarMarcadores(m = marcadores()) {
    $$("[data-marcador]").forEach((el) => { el.textContent = textoSimples(el.dataset.marcador, m); });
    $$(".editavel").forEach((el) => {
      if (el.classList.contains("editando")) return;
      el.innerHTML = renderizar(modeloDe(el.dataset.texto), m);
      el.parentElement.classList.toggle("texto-alterado", el.dataset.texto in estado.textos);
    });
    $$(".slot").forEach(desenharSlot);
    document.title = `Boletim CDs – ${m.Mes}/${m.aa} (editor)`;
  }

  // ---------- Quadros de tabela ----------

  function desenharSlot(fig) {
    const id = fig.dataset.slot;
    const dado = estado.slots[id];
    const conteudo = $(".slot-conteudo", fig);
    const status = $(".slot-status", fig);
    fig.classList.toggle("preenchido", !!dado);
    const antigo = !!dado && dado.competencia !== estado.competencia;
    fig.classList.toggle("antigo", antigo);
    $$('[data-acao="menor"], [data-acao="maior"], [data-acao="ajustar"], [data-acao="remover"]', fig)
      .forEach((bt) => { bt.hidden = !dado; });

    if (!dado) {
      conteudo.innerHTML = `
        <div class="slot-vazio so-editor">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 2.5h6v3H9zM9 11h6M9 15h4"/></svg>
          <span class="slot-vazio-titulo">
            <span class="quando-parado">Clique aqui e aperte <kbd>Ctrl</kbd> + <kbd>V</kbd></span>
            <span class="quando-foco">Pronto: aperte <kbd>Ctrl</kbd> + <kbd>V</kbd></span>
            <span class="quando-arrasta">Solte a imagem aqui</span>
          </span>
          <span class="slot-vazio-dica">Tabela copiada do Excel ou print · também dá para arrastar o arquivo</span>
        </div>`;
      status.textContent = "vazio";
      return;
    }
    if (conteudo.dataset.versao !== String(dado.quando)) {
      conteudo.innerHTML = `<div class="colado ${dado.tipo === "imagem" ? "imagem" : ""}">${dado.html}</div>`;
      conteudo.dataset.versao = String(dado.quando);
    }
    $(".colado", conteudo).style.zoom = dado.zoom || 1;
    const quando = new Date(dado.quando).toLocaleString("pt-BR",
      { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    status.textContent = antigo
      ? `é de ${rotuloCompetencia(dado.competencia)}: cole a deste mês`
      : `${Math.round((dado.zoom || 1) * 100)}%`;
    status.title = `Colado em ${quando}`;
  }

  function rotuloCompetencia(c) {
    if (!c) return "?";
    const [a, m] = c.split("-");
    return `${MESES[Number(m) - 1]}/${a.slice(2)}`;
  }

  // Reduz a tabela para caber no quadro (nunca aumenta além de 100%).
  function zoomQueCabe(fig) {
    const colado = $(".colado", fig);
    const conteudo = $(".slot-conteudo", fig);
    if (!colado) return 1;
    colado.style.zoom = 1;
    const largura = colado.getBoundingClientRect().width;
    const disponivel = conteudo.clientWidth;
    if (!largura || !disponivel) return 1;
    return Math.max(ZOOM_MIN, Math.min(1, Math.floor((disponivel / largura) * 100) / 100));
  }

  async function receber(fig, promessa) {
    let resultado;
    try {
      resultado = await promessa;
    } catch (erro) {
      avisar("Não consegui ler a área de transferência. Clique no quadro e use Ctrl+V.", true);
      return;
    }
    if (!resultado || !resultado.html) {
      avisar("Nada para colar. Copie a tabela no Excel (Ctrl+C) e tente de novo.", true);
      return;
    }
    const id = fig.dataset.slot;
    estado.slots[id] = { ...resultado, zoom: 1, competencia: estado.competencia, quando: Date.now() };
    desenharSlot(fig);
    estado.slots[id].zoom = zoomQueCabe(fig);
    desenharSlot(fig);
    await Armazenamento.gravar("slot:" + id, estado.slots[id]);
    atualizarProgresso();
    avisar(resultado.tipo === "imagem" ? "Imagem colada." : "Tabela colada.");
  }

  async function mudarZoom(fig, novo) {
    const dado = estado.slots[fig.dataset.slot];
    if (!dado) return;
    dado.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(novo * 100) / 100));
    desenharSlot(fig);
    await Armazenamento.gravar("slot:" + fig.dataset.slot, dado);
  }

  async function removerSlot(fig) {
    delete estado.slots[fig.dataset.slot];
    delete $(".slot-conteudo", fig).dataset.versao;
    desenharSlot(fig);
    await Armazenamento.apagar("slot:" + fig.dataset.slot);
    atualizarProgresso();
  }

  function slotsPendentes() {
    return $$(".slot").filter((fig) => {
      const d = estado.slots[fig.dataset.slot];
      return !d || d.competencia !== estado.competencia;
    });
  }

  function atualizarProgresso() {
    const total = $$(".slot").length;
    const feitos = total - slotsPendentes().length;
    const fracao = total ? feitos / total : 0;
    $("#progresso-num").textContent = `${feitos}/${total}`;
    $("#botao-proxima").setAttribute("aria-label", `${feitos} de ${total} tabelas do mês coladas. Ir para a próxima vazia`);
    // De amarelo (nada colado) a verde (tudo colado).
    $("#barra").style.setProperty("--cor-progresso", `hsl(${Math.round(40 + 100 * fracao)} 68% 40%)`);
    $("#progresso-barra").style.width = `${fracao * 100}%`;
    $("#linha-progresso").style.width = `${fracao * 100}%`;
    atualizarIndice(feitos, total);
  }

  // ---------- Índice das folhas ----------

  function estadoSlot(id) {
    const d = estado.slots[id];
    if (!d) return "vazio";
    return d.competencia === estado.competencia ? "ok" : "antigo";
  }

  function atualizarIndice(feitos, total) {
    const m = marcadores();
    $("#indice").innerHTML = `
      <div class="indice-topo">
        <strong>Folhas</strong>
        <span class="indice-resumo">${feitos}/${total} tabelas</span>
        <button type="button" class="icone indice-fechar" data-fechar-indice aria-label="Fechar índice">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </div>
      <ol>${PAGINAS.map((pg) => {
        const ok = pg.tabelas.filter((t) => estadoSlot(t.id) === "ok").length;
        const completa = pg.tabelas.length && ok === pg.tabelas.length;
        return `
        <li class="indice-folha${completa ? " completa" : ""}${pg.numero === folhaAtual ? " atual" : ""}" data-folha="${pg.numero}">
          <button type="button" data-ir-folha="${pg.numero}">
            <span class="indice-n">${pg.numero}</span>
            <span class="indice-nome">${Colar.escapar(textoSimples(pg.nome, m))}</span>
            ${pg.tabelas.length ? `<span class="indice-conta">${ok}/${pg.tabelas.length}</span>` : ""}
          </button>
          ${pg.tabelas.length ? `<ul>${pg.tabelas.map((t) => `
            <li><button type="button" class="estado-${estadoSlot(t.id)}" data-ir-slot="${t.id}" title="${Colar.escapar(textoSimples(t.rotulo, m))}">
              <span class="marca"></span><span>${Colar.escapar(textoSimples(t.rotulo, m))}</span>
            </button></li>`).join("")}</ul>` : ""}
        </li>`;
      }).join("")}</ol>`;
  }

  // Folha que está no meio da tela fica marcada no índice.
  let folhaAtual = 1;
  function observarFolhaAtual() {
    if (!("IntersectionObserver" in window)) return;
    const obs = new IntersectionObserver((entradas) => {
      for (const e of entradas) {
        if (!e.isIntersecting) continue;
        folhaAtual = Number(e.target.id.replace("folha-", ""));
        $$(".indice-folha").forEach((li) => li.classList.toggle("atual", Number(li.dataset.folha) === folhaAtual));
      }
    }, { rootMargin: "-45% 0px -50% 0px" });
    $$(".pagina").forEach((pg) => obs.observe(pg));
  }

  const ehGaveta = () => window.matchMedia("(max-width: 1279px)").matches;
  function abrirIndice(abrir) {
    $("#indice").classList.toggle("aberto", abrir);
    $("#indice-fundo").hidden = !abrir;
    $("#botao-indice").setAttribute("aria-expanded", String(abrir));
    if (abrir) $("#indice button")?.focus({ preventScroll: true });
  }

  function irPara(el) {
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: el.classList.contains("slot") ? "center" : "start" });
    el.focus({ preventScroll: true });
    if (ehGaveta()) abrirIndice(false);
  }

  // ---------- Menu "⋯", tema e pré-visualização ----------

  function abrirMenu(abrir) {
    $("#barra").classList.toggle("mais-aberta", abrir);
    $("#botao-mais").setAttribute("aria-expanded", String(abrir));
  }

  // Tema do editor (o boletim continua claro). Fica no localStorage: é só
  // preferência de quem usa e precisa valer antes de o IndexedDB abrir.
  function lerTema() {
    try { return localStorage.getItem("boletim-cds:tema") || ""; } catch (e) { return ""; }
  }
  function aplicarTema(tema) {
    if (tema) document.documentElement.dataset.tema = tema;
    else delete document.documentElement.dataset.tema;
    const escuro = tema ? tema === "escuro" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    const bt = $("#botao-tema");
    $(".rotulo", bt).textContent = escuro ? "Modo claro" : "Modo escuro";
    bt.title = escuro ? "Mudar o editor para o modo claro" : "Mudar o editor para o modo escuro";
  }
  function alternarTema() {
    const atual = document.documentElement.dataset.tema
      || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "escuro" : "claro");
    const novo = atual === "escuro" ? "claro" : "escuro";
    try { localStorage.setItem("boletim-cds:tema", novo); } catch (e) { /* janela anônima */ }
    aplicarTema(novo);
  }

  async function alternarPrevia(ligar) {
    if (ligar) await encerrarEdicoes();
    document.body.classList.toggle("previa", ligar);
    abrirMenu(false);
    if (ligar) $("#botao-sair-previa").focus({ preventScroll: true });
  }

  // ---------- Impressão: cada folha numa página A4 ----------

  // Na impressão o miolo da folha tem 900 px e zoom 0,81 (CSS). A folha que
  // passaria da altura útil do A4 (281 mm ≈ 1062 px) ganha um zoom menor.
  const ZOOM_IMPRESSAO = 0.81;   // igual ao zoom da .pagina no @media print do index.html
  const ALTURA_A4 = 1050;
  let impressaoPreparada = false;
  let previaAntes = false;
  // Mede cada folha como sai no papel (sem os quadros vazios, 900 px de
  // largura) e devolve { "folha-N": zoom } só das que passam da altura.
  function zoomsImpressao() {
    const cl = document.body.classList;
    const tinha = { previa: cl.contains("previa"), imprimindo: cl.contains("imprimindo") };
    cl.add("previa", "imprimindo");
    const zooms = {};
    $$(".pagina").forEach((pg) => {
      const antes = pg.style.zoom;
      pg.style.zoom = "";
      const altura = pg.offsetHeight;
      pg.style.zoom = antes;
      if (altura * ZOOM_IMPRESSAO > ALTURA_A4) zooms[pg.id] = Math.floor((ALTURA_A4 / altura) * 1000) / 1000;
    });
    if (!tinha.previa) cl.remove("previa");
    if (!tinha.imprimindo) cl.remove("imprimindo");
    return zooms;
  }
  function prepararImpressao() {
    if (impressaoPreparada) return;
    impressaoPreparada = true;
    previaAntes = document.body.classList.contains("previa");
    const zooms = zoomsImpressao();
    document.body.classList.add("previa", "imprimindo");
    $$(".pagina").forEach((pg) => { pg.style.zoom = zooms[pg.id] ? String(zooms[pg.id]) : ""; });
  }
  function desfazerImpressao() {
    if (!impressaoPreparada) return;
    impressaoPreparada = false;
    document.body.classList.remove("imprimindo");
    if (!previaAntes) document.body.classList.remove("previa");
    $$(".pagina").forEach((pg) => { pg.style.zoom = ""; });
  }

  // ---------- Textos ----------

  function comecarEdicao(el) {
    if (el.classList.contains("editando")) return;
    el.classList.add("editando");
    el.textContent = modeloDe(el.dataset.texto);
    el.setAttribute("contenteditable", "plaintext-only");
    if (el.contentEditable !== "plaintext-only") el.setAttribute("contenteditable", "true");
    el.focus();
    mostrarBarraTexto(el);
  }

  // ---------- Barra de formatação (aparece ao editar um texto) ----------

  function criarBarraTexto() {
    const barra = document.createElement("div");
    barra.id = "barra-texto";
    barra.className = "barra-texto so-editor";
    barra.hidden = true;
    barra.innerHTML =
      `<button type="button" data-fmt="negrito" title="Negrito no trecho selecionado"><b>N</b></button>` +
      Object.entries(CORES_TEXTO).map(([nome, cor]) =>
        `<button type="button" class="amostra" data-cor="${nome}" title="Pintar de ${nome}" style="background:${cor}"></button>`).join("") +
      `<span class="barra-texto-dica">Selecione um trecho e clique</span>`;
    // mousedown sem foco: o texto continua em edição e a seleção não se perde.
    barra.addEventListener("mousedown", (e) => e.preventDefault());
    barra.addEventListener("click", (e) => {
      const bt = e.target.closest("button");
      const el = $(".editavel.editando");
      if (!bt || !el) return;
      const sel = window.getSelection();
      const trecho = sel && el.contains(sel.anchorNode) ? sel.toString() : "";
      const base = trecho || "texto";
      const novo = bt.dataset.fmt === "negrito" ? `**${base}**` : `{cor:${bt.dataset.cor}}${base}{/cor}`;
      if (!sel || !el.contains(sel.anchorNode)) {
        const r = document.createRange();
        r.selectNodeContents(el);
        r.collapse(false);
        sel.removeAllRanges();
        sel.addRange(r);
      }
      document.execCommand("insertText", false, novo);
    });
    document.body.appendChild(barra);
    return barra;
  }

  function mostrarBarraTexto(el) {
    const barra = $("#barra-texto") || criarBarraTexto();
    const r = el.getBoundingClientRect();
    barra.hidden = false;
    barra.style.left = `${Math.max(8, r.left + window.scrollX)}px`;
    barra.style.top = `${Math.max(8, r.top + window.scrollY - barra.offsetHeight - 8)}px`;
  }

  function esconderBarraTexto() {
    const barra = $("#barra-texto");
    if (barra) barra.hidden = true;
  }

  // ---------- Cores gerais ----------

  function aplicarCoresGerais() {
    for (const [nome, def] of Object.entries(CORES_GERAIS)) {
      const valor = estado.cores[nome];
      if (valor) document.documentElement.style.setProperty(nome, valor);
      else document.documentElement.style.removeProperty(nome);
      const campo = $(`#painel-cores input[data-var="${nome}"]`);
      if (campo) campo.value = valor || def.padrao;
    }
  }

  function montarPainelCores() {
    const painel = $("#painel-cores");
    painel.innerHTML =
      Object.entries(CORES_GERAIS).map(([nome, def]) =>
        `<label><input type="color" data-var="${nome}" value="${def.padrao}"> ${def.rotulo}</label>`).join("") +
      `<button type="button" class="secundario" id="botao-cores-padrao">Voltar às cores do Word</button>`;
    painel.addEventListener("input", async (e) => {
      const campo = e.target.closest("input[data-var]");
      if (!campo) return;
      const nome = campo.dataset.var;
      if (campo.value.toLowerCase() === CORES_GERAIS[nome].padrao) delete estado.cores[nome];
      else estado.cores[nome] = campo.value;
      aplicarCoresGerais();
      await Armazenamento.gravar("cores", estado.cores);
    });
    $("#botao-cores-padrao").addEventListener("click", async () => {
      estado.cores = {};
      aplicarCoresGerais();
      await Armazenamento.apagar("cores");
    });
    aplicarCoresGerais();
  }

  async function terminarEdicao(el) {
    if (!el.classList.contains("editando")) return;
    const id = el.dataset.texto;
    const novo = el.innerText.replace(/\u00a0/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    el.classList.remove("editando");
    esconderBarraTexto();
    el.removeAttribute("contenteditable");
    if (novo === blocoPorId.get(id).texto || !novo) {
      delete estado.textos[id];
      await Armazenamento.apagar("texto:" + id);
    } else {
      estado.textos[id] = novo;
      await Armazenamento.gravar("texto:" + id, novo);
    }
    atualizarMarcadores();
  }

  // ---------- Exportação ----------

  function pendencias() {
    const faltam = slotsPendentes().map((fig) => "• " + $(".slot-rotulo", fig).textContent);
    const amarelos = $$(".editavel .pendente").length;
    return { faltam, amarelos };
  }

  function confirmarPendencias(acao) {
    const { faltam, amarelos } = pendencias();
    if (!faltam.length && !amarelos) return true;
    let msg = "";
    if (faltam.length) msg += `Faltam ${faltam.length} tabela(s) deste mês:\n${faltam.slice(0, 12).join("\n")}${faltam.length > 12 ? "\n..." : ""}\n\n`;
    if (amarelos) msg += `${amarelos} trecho(s) em amarelo ainda não revisado(s). Para tirar o amarelo, edite o texto e apague os colchetes [ ].\n\n`;
    msg += `${acao} assim mesmo? Quadros vazios ficam de fora.`;
    return confirm(msg);
  }

  function htmlFinal() {
    const m = marcadores();
    const copia = $("#boletim").cloneNode(true);
    copia.querySelectorAll(".so-editor").forEach((el) => el.remove());
    copia.querySelectorAll(".slot").forEach((fig) => {
      const d = estado.slots[fig.dataset.slot];
      if (!d || d.competencia !== estado.competencia) fig.remove();
    });
    copia.querySelectorAll(".pendente").forEach((el) => el.replaceWith(...el.childNodes));
    const atributosDoEditor = ["tabindex", "title", "contenteditable", "data-texto", "data-slot", "data-bloco", "draggable", "data-marcador", "data-versao", "aria-label"];
    copia.querySelectorAll(atributosDoEditor.map((a) => `[${a}]`).join())
      .forEach((el) => atributosDoEditor.forEach((a) => el.removeAttribute(a)));
    copia.querySelectorAll(".editavel").forEach((el) => el.classList.remove("editavel"));
    copia.querySelectorAll(".texto-alterado").forEach((el) => el.classList.remove("texto-alterado"));
    const coresTrocadas = Object.entries(estado.cores).map(([nome, valor]) => `${nome}:${valor}`).join(";");
    // Folhas altas ganham zoom menor na impressão, para caber numa página A4
    // também quando o PDF é feito a partir do HTML gerado (que não tem script).
    const zooms = Object.entries(zoomsImpressao()).map(([id, z]) => `#${id}{zoom:${z}}`).join("");
    const usadas = new Set();
    copia.querySelectorAll("img.im").forEach((el) => el.classList.forEach((c) => {
      if (c.startsWith("im-")) usadas.add(c.slice(3));
    }));
    const css = $("#estilo-boletim").textContent
      + `\n${cssImagens([...usadas])}`
      + (coresTrocadas ? `\n:root{${coresTrocadas}}` : "")
      + (zooms ? `\n@media print{${zooms}}` : "");
    const titulo = `Boletim Informativo – CDs MI – ${m.Mes}/${m.ano}`;
    return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${Colar.escapar(titulo)}</title>
<style>${css}</style>
</head>
<body>
<main class="boletim">${copia.innerHTML}</main>
</body>
</html>`;
  }

  // Encerra a edição em andamento direto (o blur nem sempre dispara), para o
  // texto não sair com a marcação crua (**, {cor:...}).
  async function encerrarEdicoes() {
    for (const el of $$(".editavel.editando")) await terminarEdicao(el);
  }

  async function exportar() {
    await encerrarEdicoes();
    if (!confirmarPendencias("Gerar o boletim")) return;
    const m = marcadores();
    const blob = new Blob([htmlFinal()], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Boletim Informativo - CDs MI - ${m.mm}-${m.ano}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    avisar(`Boletim gerado: ${a.download}`);
  }

  async function imprimir() {
    await encerrarEdicoes();
    if (!confirmarPendencias("Imprimir")) return;
    abrirMenu(false);
    // Quadros vazios saem da impressão pela classe "previa".
    prepararImpressao();
    window.print();
    desfazerImpressao();
  }

  // ---------- Aviso ----------

  let temporizador;
  function avisar(msg, erro = false, duracao = erro ? 5000 : 2500) {
    const el = $("#aviso");
    el.textContent = msg;
    el.classList.toggle("erro", erro);
    el.classList.add("mostrar");
    clearTimeout(temporizador);
    temporizador = setTimeout(() => el.classList.remove("mostrar"), duracao);
  }

  // Faixa fixa quando o navegador deixa de salvar: o trabalho continua na
  // tela, mas some ao fechar a página. Fechar a aba passa a pedir confirmação.
  const ALERTAS_SALVAR = {
    abrir: "<b>Este navegador não está salvando o boletim.</b> O que você colar ou editar agora some ao fechar a página. "
      + "Recarregue a página (F5). Se o aviso continuar, gere o boletim antes de fechar.",
    gravar: "<b>A última alteração não foi salva no navegador</b> (o espaço pode ter acabado). "
      + "Ela continua na tela, mas some ao fechar a página. Gere o boletim antes de fechar.",
  };
  function alertarFalhaAoSalvar(motivo) {
    const el = $("#alerta-salvar");
    el.innerHTML = ALERTAS_SALVAR[motivo] || ALERTAS_SALVAR.gravar;
    el.hidden = false;
  }
  window.addEventListener("beforeunload", (e) => {
    if (!Armazenamento.falha) return;
    e.preventDefault();
    e.returnValue = "";
  });

  // ---------- Eventos ----------

  function ligarEventos() {
    const boletim = $("#boletim");

    boletim.addEventListener("click", (e) => {
      if (document.body.classList.contains("previa")) return;
      const dc = e.target.closest("[data-deco]");
      if (dc) { ajustarDeco(dc.dataset.deco, dc.closest("[data-deco-id]").dataset.decoId); return; }
      const cx = e.target.closest("[data-caixa]");
      if (cx) { ajustarCaixa(cx.dataset.caixa, cx.dataset.caixaId); return; }
      const rab = e.target.closest("[data-rabicho]");
      if (rab) { girarSeta(rab.dataset.rabicho); return; }
      const boneco = e.target.closest("[data-boneco]");
      if (boneco) {
        if (boneco.tagName === "BUTTON") acaoBoneco(boneco.dataset.boneco, boneco.closest("[data-fala]").dataset.fala);
        return;
      }
      const restaurar =e.target.closest("[data-restaurar]");
      if (restaurar) {
        const id = restaurar.dataset.restaurar;
        delete estado.textos[id];
        Armazenamento.apagar("texto:" + id);
        atualizarMarcadores();
        return;
      }
      const texto = e.target.closest(".editavel");
      if (texto) { comecarEdicao(texto); return; }

      const fig = e.target.closest(".slot");
      if (!fig) return;
      const acao = e.target.closest("[data-acao]")?.dataset.acao;
      const dado = estado.slots[fig.dataset.slot];
      if (acao === "colar") receber(fig, Colar.daAreaDeTransferencia());
      else if (acao === "menor" && dado) mudarZoom(fig, (dado.zoom || 1) - 0.05);
      else if (acao === "maior" && dado) mudarZoom(fig, (dado.zoom || 1) + 0.05);
      else if (acao === "ajustar" && dado) mudarZoom(fig, zoomQueCabe(fig));
      else if (acao === "remover") removerSlot(fig);
      else fig.focus();
    });

    boletim.addEventListener("change", (e) => {
      const s = e.target.closest?.("select[data-boneco]");
      if (s) acaoBoneco("trocar", s.closest("[data-fala]").dataset.fala, s);
    });

    boletim.addEventListener("keydown", (e) => {
      const texto = e.target.closest(".editavel");
      if (!texto) return;
      if (!texto.classList.contains("editando") && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        comecarEdicao(texto);
      } else if (texto.classList.contains("editando") && e.key === "Escape") {
        texto.blur();
      }
    });
    boletim.addEventListener("focusout", (e) => {
      const texto = e.target.closest?.(".editavel");
      if (texto) terminarEdicao(texto);
    });

    document.addEventListener("paste", (e) => {
      if (e.target.closest?.(".editavel.editando, input, textarea")) return;
      const fig = document.activeElement?.closest?.(".slot") || e.target.closest?.(".slot");
      if (!fig) {
        avisar("Clique primeiro no quadro onde a tabela deve entrar.", true);
        return;
      }
      e.preventDefault();
      receber(fig, Colar.deEvento(e));
    });

    boletim.addEventListener("dragover", (e) => {
      if (!e.dataTransfer.types.includes("Files")) return; // arrastar balão não é arquivo
      const fig = e.target.closest(".slot");
      if (!fig) return;
      e.preventDefault();
      fig.classList.add("arrastando");
    });
    boletim.addEventListener("dragleave", (e) => {
      const fig = e.target.closest(".slot");
      // Passar por cima de um filho do quadro também dispara dragleave.
      if (fig && !fig.contains(e.relatedTarget)) fig.classList.remove("arrastando");
    });
    boletim.addEventListener("drop", (e) => {
      if (!e.dataTransfer.types.includes("Files")) return; // arrastar balão não é arquivo
      const fig = e.target.closest(".slot");
      if (!fig) return;
      e.preventDefault();
      fig.classList.remove("arrastando");
      receber(fig, Colar.deArquivo(e.dataTransfer.files[0]));
    });

    $("#campo-mes").addEventListener("change", async (e) => {
      if (!e.target.value) { e.target.value = estado.competencia; return; }
      estado.competencia = e.target.value;
      await Armazenamento.gravar("competencia", estado.competencia);
      await Armazenamento.gravar("competencia-em", mesDoCalendario());
      atualizarMarcadores();
      atualizarProgresso();
    });
    $("#campo-extracao").addEventListener("change", async (e) => {
      estado.extracao = e.target.value;
      await Armazenamento.gravar("extracao", estado.extracao);
      atualizarMarcadores();
    });

    $("#botao-proxima").addEventListener("click", () => {
      const prox = slotsPendentes()[0];
      if (!prox) { avisar("Todas as tabelas do mês estão coladas."); return; }
      prox.scrollIntoView({ behavior: "smooth", block: "center" });
      prox.focus({ preventScroll: true });
    });
    $("#botao-limpar").addEventListener("click", async () => {
      if (!confirm("Apagar TODAS as tabelas coladas? Os textos editados continuam.")) return;
      for (const id of Object.keys(estado.slots)) await Armazenamento.apagar("slot:" + id);
      estado.slots = {};
      $$(".slot-conteudo").forEach((c) => delete c.dataset.versao);
      atualizarMarcadores();
      atualizarProgresso();
    });
    ligarArrastar();
    ligarMoverLivre();
    ligarRedimensionar();
    $("#botao-ordem").addEventListener("click", async () => {
      if (!Object.keys(estado.ordem).length && !Object.keys(estado.posicoes).length) { avisar("Tudo já está no lugar original."); return; }
      if (!confirm("Voltar balões, textos e bonecos ao lugar original?")) return;
      estado.ordem = {};
      estado.posicoes = {};
      estado.decos = {};
      await Armazenamento.apagar("decos");
      await Armazenamento.apagar("ordem");
      await Armazenamento.apagar("posicoes");
      montar();
    });
    montarPainelCores();
    $("#botao-cores").addEventListener("click", () => {
      const painel = $("#painel-cores");
      painel.hidden = !painel.hidden;
      $("#botao-cores").setAttribute("aria-expanded", String(!painel.hidden));
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#painel-cores, #botao-cores")) $("#painel-cores").hidden = true;
      // Fecha ao clicar fora ou ao escolher um item (Cores mantém o menu aberto, pois abre o painel).
      if (!e.target.closest("#barra-mais, #botao-mais") || e.target.closest(".barra-acoes button:not(#botao-cores)")) abrirMenu(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !$("#barra").classList.contains("mais-aberta")) return;
      abrirMenu(false);
      $("#botao-mais").focus();
    });
    $("#botao-exportar").addEventListener("click", () => { abrirMenu(false); exportar(); });
    $("#botao-pdf").addEventListener("click", imprimir);
    // Ctrl+P também passa pelo ajuste das folhas ao A4.
    window.addEventListener("beforeprint", prepararImpressao);
    window.addEventListener("afterprint", desfazerImpressao);

    // Menu "Mais" (⋯)
    $("#botao-mais").addEventListener("click", () => abrirMenu(!$("#barra").classList.contains("mais-aberta")));

    // Índice das folhas
    $("#botao-indice").addEventListener("click", () => abrirIndice(!$("#indice").classList.contains("aberto")));
    $("#indice-fundo").addEventListener("click", () => abrirIndice(false));
    $("#indice").addEventListener("click", (e) => {
      if (e.target.closest("[data-fechar-indice]")) { abrirIndice(false); return; }
      const folha = e.target.closest("[data-ir-folha]");
      if (folha) { irPara($(`#folha-${folha.dataset.irFolha}`)); return; }
      const slot = e.target.closest("[data-ir-slot]");
      if (slot) irPara($(`.slot[data-slot="${slot.dataset.irSlot}"]`));
    });

    // Tema e pré-visualização
    $("#botao-tema").addEventListener("click", alternarTema);
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => aplicarTema(lerTema()));
    $("#botao-previa").addEventListener("click", () => alternarPrevia(true));
    $("#botao-sair-previa").addEventListener("click", () => alternarPrevia(false));

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (document.body.classList.contains("previa")) alternarPrevia(false);
      if ($("#indice").classList.contains("aberto")) abrirIndice(false);
      if ($("#barra").classList.contains("mais-aberta")) abrirMenu(false);
    });

    // Altura da barra fixa: o índice e as rolagens começam abaixo dela.
    const barra = $("#barra");
    const medirBarra = () => document.documentElement.style.setProperty("--barra-h", `${barra.offsetHeight}px`);
    if ("ResizeObserver" in window) new ResizeObserver(medirBarra).observe(barra);
    medirBarra();

    // Botões só com ícone: o nome aparece na dica.
    $$(".barra button").forEach((bt) => {
      const rotulo = $(".rotulo", bt);
      if (rotulo && !bt.title) bt.title = rotulo.textContent.trim();
    });
    $("#botao-fechar-ajuda").addEventListener("click", () => {
      $("#ajuda").hidden = true;
      Armazenamento.gravar("ajuda-fechada", true);
    });
  }

  // ---------- Início ----------

  // Mês do boletim ao abrir. O mês salvo vale no mês do calendário em que foi
  // escolhido. Num mês novo, se ele ficou para trás do padrão (mês anterior ao
  // atual), avança para o padrão e a data da extração volta para hoje. Sem
  // isso, o mês de outubro ficava salvo em dezembro e as tabelas coladas
  // ganhavam o mês errado. Devolve true se avançou.
  async function carregarCompetencia() {
    const padrao = competenciaPadrao();
    const salva = await Armazenamento.ler("competencia");
    const escolhidaEm = await Armazenamento.ler("competencia-em");
    if (salva && (salva >= padrao || escolhidaEm === mesDoCalendario())) {
      estado.competencia = salva;
      estado.extracao = (await Armazenamento.ler("extracao")) || hojeIso();
      return false;
    }
    // Grava também na primeira abertura: sem o mês salvo, a data da extração
    // escolhida voltava para hoje a cada F5.
    estado.competencia = padrao;
    estado.extracao = hojeIso();
    await Armazenamento.gravar("competencia", estado.competencia);
    await Armazenamento.gravar("competencia-em", mesDoCalendario());
    await Armazenamento.gravar("extracao", estado.extracao);
    return !!salva;
  }

  // ---------- Arrastar balões (mudar a ordem na folha) ----------

  function ligarArrastar() {
    const raiz = $("#boletim");
    let arrastando = null;   // id do bloco
    let alvo = null;         // { id, depois }
    const limpar = () => $$(".alvo-antes, .alvo-depois").forEach((e) => e.classList.remove("alvo-antes", "alvo-depois"));
    raiz.addEventListener("dragstart", (e) => {
      const alcaEl = e.target.closest && e.target.closest(".alca");
      if (!alcaEl) return;
      const bloco = alcaEl.closest("[data-bloco]");
      arrastando = bloco.dataset.bloco;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", arrastando);
      e.dataTransfer.setDragImage(bloco, 24, 16);
      bloco.classList.add("arrastado");
    });
    raiz.addEventListener("dragover", (e) => {
      if (!arrastando) return;
      let el = e.target.closest && e.target.closest("[data-bloco]");
      limpar();
      if (el && el.dataset.bloco === arrastando) { alvo = null; return; }
      // Fora de qualquer bloco (vão, boneco, fim da folha): usa o mais próximo na vertical.
      if (!el) el = maisProximo(e.clientY, e.target.closest(".pagina"));
      if (!el) { alvo = null; return; }
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const depois = e.clientY > r.top + r.height / 2;
      el.classList.add(depois ? "alvo-depois" : "alvo-antes");
      alvo = { id: el.dataset.bloco, depois };
    });
    const maisProximo = (y, pagina) => {
      let melhor = null, dist = Infinity;
      $$("[data-bloco]", pagina || raiz).forEach((el) => {
        if (el.dataset.bloco === arrastando) return;
        const r = el.getBoundingClientRect();
        const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
        if (d < dist) { dist = d; melhor = el; }
      });
      return melhor;
    };
    const fim = () => {
      arrastando = null; alvo = null; limpar();
      $$(".arrastado").forEach((e) => e.classList.remove("arrastado"));
    };
    raiz.addEventListener("dragend", fim);
    raiz.addEventListener("drop", async (e) => {
      if (!arrastando || !alvo) return;
      e.preventDefault();
      const mover = arrastando, ref = alvo;
      fim();
      await moverBloco(mover, ref.id, ref.depois);
    });
  }

  // Redimensionar: a alça ⤡ do canto inferior direito muda largura (% da seção)
  // e altura mínima (cqi) da caixa.
  function ligarRedimensionar() {
    const raiz = $("#boletim");
    let ativo = null;
    raiz.addEventListener("pointerdown", (e) => {
      const al = e.target.closest(".redim");
      if (!al || document.body.classList.contains("previa") || e.button > 0) return;
      e.preventDefault();
      const el = al.closest("[data-bloco]");
      const sec = el.closest(".secao");
      const cs = getComputedStyle(sec);
      const cont = sec.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const sonda = document.createElement("div");
      sonda.style.cssText = "position:absolute;visibility:hidden;width:100cqi;height:0";
      el.closest(".pagina").appendChild(sonda);
      const un = sonda.getBoundingClientRect().width / 100 || 7;
      sonda.remove();
      ativo = { el, id: el.dataset.bloco, x0: e.clientX, y0: e.clientY, w0: el.offsetWidth, h0: el.offsetHeight, cont, un,
        tabela: el.classList.contains("slot") && estado.slots[el.dataset.bloco] };
      al.setPointerCapture(e.pointerId);
      el.classList.add("arrastado");
    });
    raiz.addEventListener("pointermove", (e) => {
      if (!ativo) return;
      const l = Math.round(Math.min(100, Math.max(30, (ativo.w0 + e.clientX - ativo.x0) / ativo.cont * 100)));
      const a = Math.max(0, Math.round((ativo.h0 + e.clientY - ativo.y0) / ativo.un * 10) / 10);
      ativo.novo = { l, a };
      ativo.el.style.setProperty("--larg", l + "%");
      if (ativo.tabela) {
        // Quadro de tabela: a tabela cresce e encolhe junto com a largura do quadro.
        const novaLargura = Math.max(60, ativo.w0 + e.clientX - ativo.x0);
        ativo.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round((ativo.tabela.zoom || 1) * novaLargura / ativo.w0 * 100) / 100));
        $(".colado", ativo.el).style.zoom = ativo.zoom;
      } else {
        ativo.el.style.setProperty("--alt", a);
      }
    });
    const soltar = async () => {
      if (!ativo) return;
      const t = ativo; ativo = null;
      t.el.classList.remove("arrastado");
      if (!t.novo) return;
      if (t.tabela) {
        const d = estado.caixas[t.id] || { l: 100, f: 1 };
        d.l = t.novo.l;
        if (d.l === 100 && d.f === 1 && !d.a) delete estado.caixas[t.id]; else estado.caixas[t.id] = d;
        await Armazenamento.gravar("caixas", estado.caixas);
        await mudarZoom(t.el, t.zoom);
        return;
      }
      const d = estado.caixas[t.id] || { l: 100, f: 1 };
      d.l = t.novo.l; d.a = t.novo.a;
      if (d.l === 100 && d.f === 1 && d.a < 1) delete estado.caixas[t.id]; else estado.caixas[t.id] = d;
      await Armazenamento.gravar("caixas", estado.caixas);
    };
    raiz.addEventListener("pointerup", soltar);
    raiz.addEventListener("pointercancel", soltar);
  }

  // Mover livre: arrasta o balão/texto (pela alça ✥) ou o boneco (pela imagem)
  // para qualquer ponto. Guarda o deslocamento em cqi (largura da folha), então
  // vale na tela, na impressão e no HTML exportado.
  function ligarMoverLivre() {
    const raiz = $("#boletim");
    let ativo = null;
    let arrastou = false;
    // Soltar o botão do link depois de arrastar não deve abrir a página.
    raiz.addEventListener("click", (e) => {
      if (arrastou && e.target.closest(".link-bloco")) { e.preventDefault(); e.stopPropagation(); }
      arrastou = false;
    }, true);
    const alvoDe = (t) => {
      const al = t.closest(".alca-livre");
      if (al) { const el = al.closest("[data-bloco]"); return { el, chave: el.dataset.bloco }; }
      const dm = t.closest(".deco-mover");
      if (dm) {
        const el = dm.closest(".deco-ajuste");
        const id = el.dataset.decoId;
        return { el, chave: "d:" + id, par: document.querySelector(`#secao-${id} .secao-deco`) };
      }
      const lg = t.closest(".slot-legenda");
      if (lg) return { el: lg, chave: "l:" + lg.closest(".slot").dataset.slot };
      const lk = t.closest(".link-bloco");
      if (lk) return { el: lk, chave: lk.dataset.bloco };
      const ti = t.closest(".titulos");
      if (ti) return { el: ti, chave: "h:" + ti.closest(".pagina").id.replace("folha-", "") };
      const ft = t.closest(".faixa-titulo");
      if (ft) return { el: ft, chave: "t:" + ft.closest(".secao").id.replace(/^secao-/, "") };
      const im = t.closest(".personagem img");
      if (im) { const el = im.closest(".personagem"); return { el, chave: "p:" + el.querySelector("[data-fala]").dataset.fala }; }
      return null;
    };
    const cqiEmPx = (el) => {
      const sonda = document.createElement("div");
      sonda.style.cssText = "position:absolute;visibility:hidden;width:100cqi;height:0";
      el.closest(".pagina").appendChild(sonda);
      const px = sonda.getBoundingClientRect().width / 100;
      sonda.remove();
      return px || 7;
    };
    raiz.addEventListener("pointerdown", (e) => {
      if (document.body.classList.contains("previa") || e.button > 0) return;
      const a = alvoDe(e.target);
      if (!a) return;
      e.preventDefault();
      arrastou = false;
      const base = estado.posicoes[a.chave] || { x: 0, y: 0 };
      ativo = { ...a, x0: e.clientX, y0: e.clientY, base, un: cqiEmPx(a.el) };
      e.target.setPointerCapture(e.pointerId);
      a.el.classList.add("arrastado");
    });
    raiz.addEventListener("pointermove", (e) => {
      if (!ativo) return;
      const x = Math.round((ativo.base.x + (e.clientX - ativo.x0) / ativo.un) * 10) / 10;
      const y = Math.round((ativo.base.y + (e.clientY - ativo.y0) / ativo.un) * 10) / 10;
      ativo.novo = { x, y };
      if (Math.abs(e.clientX - ativo.x0) + Math.abs(e.clientY - ativo.y0) > 4) arrastou = true;
      ativo.el.style.translate = `${x}cqi ${y}cqi`;
      if (ativo.par) ativo.par.style.translate = `${x}cqi ${y}cqi`;
    });
    const soltar = async () => {
      if (!ativo) return;
      const a = ativo; ativo = null;
      a.el.classList.remove("arrastado");
      if (!a.novo) return;
      if (a.novo.x === 0 && a.novo.y === 0) delete estado.posicoes[a.chave]; else estado.posicoes[a.chave] = a.novo;
      await Armazenamento.gravar("posicoes", estado.posicoes);
    };
    raiz.addEventListener("pointerup", soltar);
    raiz.addEventListener("pointercancel", soltar);
    raiz.addEventListener("dblclick", async (e) => {
      const a = alvoDe(e.target);
      if (!a || !(a.chave in estado.posicoes)) return;
      delete estado.posicoes[a.chave];
      a.el.style.translate = "";
      if (a.par) a.par.style.translate = "";
      await Armazenamento.gravar("posicoes", estado.posicoes);
    });
  }

  async function moverBloco(id, idAlvo, depois) {
    const listas = {};
    SECOES.forEach((s) => { listas[s.id] = blocosDe(s).map((b) => b.id); });
    const de = SECOES.find((s) => listas[s.id].includes(id));
    listas[de.id] = listas[de.id].filter((x) => x !== id);
    const para = SECOES.find((s) => listas[s.id].includes(idAlvo));
    listas[para.id].splice(listas[para.id].indexOf(idAlvo) + (depois ? 1 : 0), 0, id);
    estado.ordem[de.id] = listas[de.id];
    estado.ordem[para.id] = listas[para.id];
    await Armazenamento.gravar("ordem", estado.ordem);
    montar();
  }

  async function iniciar() {
    Armazenamento.aoFalhar(alertarFalhaAoSalvar);
    const avancou = await carregarCompetencia();
    for (const id of blocoPorId.keys()) {
      const b = blocoPorId.get(id);
      if (b.tipo === "tabela") {
        const s = await Armazenamento.ler("slot:" + id);
        if (s) estado.slots[id] = s;
      } else if (b.texto) {
        const t = await Armazenamento.ler("texto:" + id);
        if (t) estado.textos[id] = t;
      }
    }
    estado.cores = (await Armazenamento.ler("cores")) || {};
    estado.personagens = (await Armazenamento.ler("personagens")) || {};
    estado.falas = (await Armazenamento.ler("falas")) || {};
    estado.ordem = (await Armazenamento.ler("ordem")) || {};
    estado.decos = (await Armazenamento.ler("decos")) || {};
    estado.posicoes = (await Armazenamento.ler("posicoes")) || {};
    estado.caixas = (await Armazenamento.ler("caixas")) || {};
    estado.lados = (await Armazenamento.ler("lados")) || {};
    estado.bonecos = (await Armazenamento.ler("bonecos")) || {};
    estado.setas = (await Armazenamento.ler("setas")) || {};
    aplicarPersonagens();
    if (await Armazenamento.ler("ajuda-fechada")) $("#ajuda").hidden = true;
    $("#campo-mes").value = estado.competencia;
    $("#campo-extracao").value = estado.extracao;
    await medirImagens();
    $("#imagens-boletim").textContent = cssImagens();
    montar();
    ligarEventos();
    observarFolhaAtual();
    if (avancou) {
      const m = marcadores();
      avisar(`Mês novo: o boletim passou para ${m.Mes}/${m.ano} e a data da extração voltou para hoje. Confira na barra do topo.`, false, 9000);
    }
  }

  aplicarTema(lerTema());

  iniciar();
})();
