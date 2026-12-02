/* Gerador do relatório de obra E5 (layout aprovado) em .docx, direto no navegador.
   Usa a biblioteca docx (vendor/docx.js). Interface: window.E5Docx.gerar(cfg, aoProgredir) -> Promise<Blob>
   cfg = { obra:{nome_exibicao, cidade_assinatura, ficha:{...}}, mesRotulo, dataAssinatura, chuva:{dias:{"AAAA-MM-DD":bool}},
           figs:[url1, url2], blocos:[{toc, subtitulo, grupos:[{titulo, texto, fotos:[url,...]}]}], base:"assets/e5/" } */
(function () {
  "use strict";
  var OURO = "AF9253", BEGE = "EBE3D2", MARROM = "673C10", TEXTO = "1A1A1A", OURO2 = "9C7F45", FONTE = "Montserrat";
  var CM = 566.929;                       // twips por cm
  var PX = 37.7953;                       // pixels (96 dpi) por cm
  function tw(cm) { return Math.round(cm * CM); }

  function carregar(url) { return fetch(url).then(function (r) { if (!r.ok) throw new Error("não abriu " + url); return r.blob(); }); }
  function bmp(blob) { return createImageBitmap(blob, { imageOrientation: "from-image" }).catch(function () { return createImageBitmap(blob); }); }
  function paraBytes(canvas, tipo, q) {
    return new Promise(function (ok, erro) {
      canvas.toBlob(function (b) { if (!b) return erro(new Error("imagem")); b.arrayBuffer().then(function (ab) { ok(new Uint8Array(ab)); }); }, tipo, q);
    });
  }
  // recorta para preencher a caixa (sem esticar) e desenha a borda preta de 3 px
  async function fotoRecortada(url, W, H) {
    var b = await bmp(await carregar(url)), pw = Math.round(W * 130), ph = Math.round(H * 130);
    var c = document.createElement("canvas"); c.width = pw; c.height = ph; var g = c.getContext("2d");
    var esc = Math.max(pw / b.width, ph / b.height), sw = pw / esc, sh = ph / esc;
    g.imageSmoothingQuality = "high";
    g.drawImage(b, (b.width - sw) / 2, (b.height - sh) / 2, sw, sh, 0, 0, pw, ph);
    g.strokeStyle = "#000"; g.lineWidth = 3; g.strokeRect(1.5, 1.5, pw - 3, ph - 3);
    if (b.close) b.close();
    return paraBytes(c, "image/jpeg", 0.85);
  }
  // figuras da ficha: mantém a proporção, só limita o tamanho e põe a borda
  async function figura(url, larguraCm) {
    var b = await bmp(await carregar(url)), m = Math.min(1, 1600 / b.width), w = Math.round(b.width * m), h = Math.round(b.height * m);
    var c = document.createElement("canvas"); c.width = w; c.height = h; var g = c.getContext("2d");
    g.drawImage(b, 0, 0, w, h); g.strokeStyle = "#000"; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2);
    if (b.close) b.close();
    return { dados: await paraBytes(c, "image/jpeg", 0.88), larg: larguraCm, alt: larguraCm * h / w };
  }
  async function rosca(dias) {
    var ks = Object.keys(dias).sort(), n = ks.length, S = 1100, c = document.createElement("canvas"); c.width = c.height = S;
    var g = c.getContext("2d"), esc = S / 2.46, cx = S / 2, cy = S / 2, R = 1.0 * esc, r = 0.6 * esc;
    for (var k = 0; k < n; k++) {
      var a0 = -Math.PI / 2 + k * 2 * Math.PI / n, a1 = -Math.PI / 2 + (k + 1) * 2 * Math.PI / n;
      g.beginPath(); g.arc(cx, cy, R, a0, a1); g.arc(cx, cy, r, a1, a0, true); g.closePath();
      g.fillStyle = "#" + (dias[ks[k]] ? OURO : BEGE); g.fill(); g.lineWidth = 3; g.strokeStyle = "#fff"; g.stroke();
      var am = (a0 + a1) / 2; g.fillStyle = "#111"; g.font = "30px Montserrat, Arial, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(ks[k].slice(8), cx + 1.17 * esc * Math.cos(am), cy + 1.17 * esc * Math.sin(am));
    }
    return paraBytes(c, "image/png");
  }
  async function bytesDe(url) { return new Uint8Array(await (await carregar(url)).arrayBuffer()); }

  async function gerar(cfg, aoProgredir) {
    var D = window.docx; if (!D) throw new Error("biblioteca docx não carregada");
    aoProgredir = aoProgredir || function () {};
    var base = cfg.base || "assets/e5/", obra = cfg.obra, f = obra.ficha || {};
    var A = {
      capa: await bytesDe(base + "capa.jpg"), bege: await bytesDe(base + "banda_bege.png"), ouro: await bytesDe(base + "banda_ouro.png"),
      marca: await bytesDe(base + "marca.png"), rodape: await bytesDe(base + "rodape.png")
    };
    var ids = 0;
    function flutua(dados, larg, alt, x, y, atras, centro, nome) {
      return new D.ImageRun({ data: dados, transformation: { width: larg * PX, height: alt * PX }, altText: { name: nome || "img", description: nome || "img", title: nome || "img" },
        floating: {
          horizontalPosition: centro ? { relative: D.HorizontalPositionRelativeFrom.PAGE, align: D.HorizontalPositionAlign.CENTER } : { relative: D.HorizontalPositionRelativeFrom.PAGE, offset: Math.round(x * 360000) },
          verticalPosition: { relative: D.VerticalPositionRelativeFrom.PAGE, offset: Math.round(y * 360000) },
          behindDocument: !!atras, allowOverlap: true, lockAnchor: false, wrap: { type: D.TextWrappingType.NONE }, zIndex: 10 + (ids++)
        } });
    }
    function inline(dados, larg, alt, nome) {
      return new D.ImageRun({ data: dados, transformation: { width: larg * PX, height: alt * PX }, altText: { name: nome || "img", description: nome || "img", title: nome || "img" } });
    }
    function tr(texto, o) {
      o = o || {};
      return new D.TextRun({ text: texto, font: FONTE, size: Math.round((o.tam || 10) * 2), bold: !!o.neg, italics: !!o.it, color: o.cor || TEXTO,
        characterSpacing: o.esp ? Math.round(o.esp * 20) : undefined, shading: o.fundo ? { type: D.ShadingType.CLEAR, fill: o.fundo, color: "auto" } : undefined });
    }
    function P(filhos, o) {
      o = o || {};
      var sp = { before: Math.round((o.antes || 0) * 20), after: Math.round((o.depois === undefined ? 6 : o.depois) * 20) };
      if (o.linhaExata) { sp.line = Math.round(o.linhaExata * 20); sp.lineRule = D.LineRuleType.EXACT; } else { sp.line = Math.round((o.linha || 1.0) * 240); sp.lineRule = D.LineRuleType.AUTO; }
      return new D.Paragraph({ children: filhos, alignment: o.alinh || D.AlignmentType.JUSTIFIED, spacing: sp, keepNext: !!o.keepNext,
        indent: (o.recuoEsq || o.recuoDir || o.primeira) ? { left: tw(o.recuoEsq || 0), right: tw(o.recuoDir || 0), firstLine: o.primeira ? tw(o.primeira) : undefined } : undefined,
        tabStops: o.tabs, style: o.estilo });
    }
    var CEN = D.AlignmentType.CENTER, ESQ = D.AlignmentType.LEFT;

    // ----- cabeçalhos e rodapés
    function cabecalho(titulo, sub, o) {
      o = o || {};
      var filhos = [flutua(o.banda === "ouro" ? A.ouro : A.bege, 21.0, o.alt || 3.2, 0, 0, true, false, "banda")];
      if (o.marca) filhos.push(flutua(A.marca, o.marca[0], o.marca[1], 0, o.marca[2], true, true, "marca"));
      filhos.push(tr(titulo, { tam: o.tam || 16, neg: true, cor: o.corTit || MARROM, esp: o.esp }));
      var ps = [P(filhos, { alinh: CEN, antes: o.antes === undefined ? 22 : o.antes, depois: 2, recuoEsq: o.recuo, recuoDir: o.recuo })];
      if (sub) ps.push(P([tr(sub, { tam: 10, neg: true, cor: o.corTit || MARROM })], { alinh: CEN, antes: 0, depois: 0 }));
      return new D.Header({ children: ps });
    }
    function rodape(comLogo) {
      if (!comLogo) return new D.Footer({ children: [P([], { depois: 0 })] });
      var cor = { tam: 9.5, cor: OURO2 };
      return new D.Footer({ children: [P([inline(A.rodape, 1.23, 0.85, "logo"), new D.TextRun({ text: "\tPágina ", font: FONTE, size: 19, color: OURO2 }),
        new D.TextRun({ children: [D.PageNumber.CURRENT], font: FONTE, size: 19, color: OURO2 }), new D.TextRun({ text: " de ", font: FONTE, size: 19, color: OURO2 }),
        new D.TextRun({ children: [D.PageNumber.TOTAL_PAGES], font: FONTE, size: 19, color: OURO2 })],
        { alinh: ESQ, depois: 0, tabs: [{ type: D.TabStopType.RIGHT, position: tw(16.5) }] })] });
    }
    function secao(top, hdr, ftr, filhos, o) {
      o = o || {};
      return { properties: { type: D.SectionType.NEXT_PAGE, page: { size: { width: tw(21.0), height: tw(29.7) },
        margin: { top: tw(top), bottom: tw(o.baixo || 1.8), left: tw(o.lados || 1.5), right: tw(o.lados || 1.5), header: 0, footer: tw(o.rod || 0.9) } } },
        headers: { default: hdr }, footers: { default: ftr }, children: filhos };
    }

    var secoes = [], nB = cfg.blocos.length;
    // ----- capa
    secoes.push(secao(2.3, new D.Header({ children: [P([flutua(A.capa, 21.0, 29.7, 0, 0, true, false, "capa")], { depois: 0 })] }), rodape(false), [
      P([tr("RELATÓRIO DE OBRA", { tam: 25, neg: true, cor: MARROM })], { alinh: CEN, depois: 2 }),
      P([tr(String(obra.nome_exibicao || "").toUpperCase(), { tam: 13.5, cor: MARROM })], { alinh: CEN, depois: 0 }),
      P([tr(String(cfg.mesRotulo || "").toUpperCase(), { tam: 13, cor: MARROM, esp: 1 })], { alinh: CEN, antes: 640, depois: 0 })
    ], { baixo: 1.0, rod: 0.5 }));

    // ----- sumário (números de página são campos do Word: atualizam ao abrir)
    var itens = [["1. Dados Referentes à Obra", "dados", true], ["2. Registro do Mês Relacionadas ao Tempo", "chuva", true]];
    cfg.blocos.forEach(function (bl, bi) {
      itens.push([(3 + bi) + ". " + bl.toc, "b" + bi, true]);
      bl.grupos.forEach(function (g, k) { itens.push([(3 + bi) + "." + (k + 1) + " " + g.titulo, "b" + bi + "g" + k, false]); });
    });
    itens.push([(3 + nB) + ". Termo de Encerramento", "termo", true]);
    var sum = itens.map(function (it) {
      return P([tr(it[0], { tam: 11.5, neg: it[2], cor: "111111" }), tr("\t", { tam: 11.5 }), new D.PageReference("m_" + it[1])],
        { alinh: ESQ, depois: it[2] ? 9 : 7.5, recuoEsq: 2.0, estilo: it[2] ? "SumN" : "SumS", tabs: [{ type: D.TabStopType.RIGHT, position: tw(17.0), leader: D.LeaderType.DOT }] });
    });
    sum.forEach(function (p) { /* tamanho do número igual ao do texto, definido abaixo */ });
    secoes.push(secao(4.93, cabecalho("SUMÁRIO", null, { banda: "bege", marca: [10.5, 7.24, 13.6], tam: 25, antes: 24, esp: 7 }), rodape(true), sum));

    function marca(id, filhos) { return new D.Bookmark({ id: "m_" + id, children: filhos }); }

    // ----- 1. dados
    var figs = [];
    for (var q = 0; q < 2; q++) { if (cfg.figs && cfg.figs[q]) figs.push(await figura(cfg.figs[q], q === 0 ? 13.59 : 10.62)); }
    function campoF(r, v, depois) { return P([tr(r + ": ", { tam: 10.5, neg: true }), tr(v || "", { tam: 10.5 })], { alinh: ESQ, depois: depois, linhaExata: 16 }); }
    var dados = [
      P([marca("dados", [tr("", { tam: 1 })]), tr("Proprietário(a): ", { tam: 10.5, neg: true }), tr(f.proprietario || "", { tam: 10.5 })], { alinh: ESQ, depois: 10, linhaExata: 16 }),
      campoF("Responsável pelo projeto arquitetônico", f.resp_projeto, 0), campoF("Responsável pela execução", f.resp_execucao, 9), campoF("Localização", f.localizacao, 0)
    ];
    figs.forEach(function (fg, i) {
      dados.push(P([inline(fg.dados, fg.larg, fg.alt, "figura" + (i + 1))], { alinh: CEN, antes: i === 0 ? 21 : 10, depois: 2 }));
      dados.push(P([tr(f["legenda_fig" + (i + 1)] || "", { tam: 8 })], { alinh: CEN, depois: 4 }));
    });
    secoes.push(secao(3.62, cabecalho("1. DADOS REFERENTES À OBRA", null, { banda: "bege", tam: 17, antes: 29 }), rodape(true), dados));

    // ----- 2. chuva
    var chu = [];
    if (cfg.chuva && cfg.chuva.dias && Object.keys(cfg.chuva.dias).length) {
      var rb = await rosca(cfg.chuva.dias);
      chu.push(P([marca("chuva", [tr("", { tam: 1 })]), inline(rb, 15.5, 15.5, "chuva")], { alinh: CEN, depois: 6 }));
      [[BEGE, "DIAS SEM CHUVA"], [OURO, "DIAS COM CHUVA"]].forEach(function (l) {
        chu.push(P([tr("  ●  ", { tam: 18, cor: l[0] }), tr("  " + l[1], { tam: 9, neg: true })], { alinh: ESQ, depois: 12, recuoEsq: 1.6 }));
      });
    } else chu.push(P([marca("chuva", [tr("[A CONFIRMAR] Sem dados de chuva neste relatório.", { tam: 10, neg: true, cor: "9C2A2A" })])], { alinh: CEN, antes: 60 }));
    secoes.push(secao(4.3, cabecalho("2. REGISTROS DO MÊS RELACIONADAS AO TEMPO", null, { banda: "ouro", alt: 3.6, corTit: "FFFFFF", tam: 16, antes: 28, recuo: 3.3 }), rodape(true), chu));

    // ----- blocos de registros
    var feitas = 0, total = 0;
    cfg.blocos.forEach(function (bl) { bl.grupos.forEach(function (g) { total += g.fotos.length; }); });
    for (var bi = 0; bi < nB; bi++) {
      var bl = cfg.blocos[bi], n = 3 + bi, corpo = [];
      for (var k = 0; k < bl.grupos.length; k++) {
        var g = bl.grupos[k];
        corpo.push(P([marca("b" + bi + "g" + k, [tr(" " + n + "." + (k + 1) + " " + g.titulo.toUpperCase() + " ", { tam: 9, neg: true, cor: "FFFFFF", fundo: OURO })])], { alinh: ESQ, antes: 4, depois: 0, keepNext: true }));
        corpo.push(P([tr(g.texto, { tam: 10 })], { alinh: D.AlignmentType.JUSTIFIED, depois: 6, linhaExata: 15.5, keepNext: true }));
        var bytes = [];
        for (var j = 0; j < g.fotos.length; j++) {
          bytes.push(await fotoRecortada(g.fotos[j], 8.46, 6.72)); feitas++; aoProgredir("Preparando as fotos " + feitas + " de " + total + "...");
        }
        for (var i = 0; i < bytes.length; i += 2) {
          var par = bytes.slice(i, i + 2), dois = par.length === 2, larg = dois ? [8.46, 0.53, 8.46] : [8.46];
          var semBorda = { style: D.BorderStyle.NONE, size: 0, color: "FFFFFF" }, bordas = { top: semBorda, bottom: semBorda, left: semBorda, right: semBorda, insideHorizontal: semBorda, insideVertical: semBorda };
          var cel = function (w, dados) {
            return new D.TableCell({ width: { size: tw(w), type: D.WidthType.DXA }, borders: { top: semBorda, bottom: semBorda, left: semBorda, right: semBorda },
              margins: { top: 0, bottom: 0, left: 0, right: 0 },
              children: [P(dados ? [inline(dados, 8.46, 6.72, "foto")] : [], { alinh: CEN, depois: 0 })] });
          };
          var cels = dois ? [cel(8.46, par[0]), cel(0.53, null), cel(8.46, par[1])] : [cel(8.46, par[0])];
          corpo.push(new D.Table({ columnWidths: larg.map(tw), width: { size: larg.reduce(function (a, b) { return a + tw(b); }, 0), type: D.WidthType.DXA },
            layout: D.TableLayoutType.FIXED, alignment: dois ? D.AlignmentType.LEFT : D.AlignmentType.CENTER, borders: bordas,
            margins: { top: 0, bottom: 0, left: 0, right: 0 }, indent: { size: dois ? 10 : 0, type: D.WidthType.DXA },
            rows: [new D.TableRow({ cantSplit: true, children: cels })] }));
          corpo.push(P([], { depois: 0, linhaExata: 8 }));
        }
      }
      if (!bl.grupos.length) corpo.push(P([tr("[A CONFIRMAR] Sem fotos neste período.", { tam: 10, neg: true, cor: "9C2A2A" })]));
      // marcador do bloco no primeiro parágrafo
      corpo.unshift(P([marca("b" + bi, [tr("", { tam: 1 })])], { depois: 0, linhaExata: 1 }));
      secoes.push(secao(4.25, cabecalho(n + ". REGISTROS DA OBRA NO PERÍODO", String(bl.subtitulo || "").toUpperCase(), { banda: "ouro", alt: 3.6, corTit: "FFFFFF", tam: 16, antes: 30 }), rodape(true), corpo));
    }

    // ----- termo de encerramento
    var ass = [f.assinante_nome, f.assinante_cargo, f.assinante_crea].map(function (t) { return String(t || "").toUpperCase(); });
    var termo = [
      P([marca("termo", [tr("Este relatório de obra contém ", { tam: 10, cor: MARROM })]), new D.TextRun({ children: [D.PageNumber.TOTAL_PAGES], font: FONTE, size: 20, color: MARROM }),
        tr(" páginas numeradas sequencialmente. O documento tem como objetivo manter os clientes informados sobre o andamento da obra. Segue devidamente assinado pela empresa " + (f.empresa || "E5 Engenharia") + ". Em caso de dúvidas, estamos à disposição para quaisquer esclarecimentos.", { tam: 10, cor: MARROM })],
        { alinh: D.AlignmentType.JUSTIFIED, depois: 0, linhaExata: 15.5, primeira: 0.5 }),
      P([tr("Firmo o presente.", { tam: 9.5, neg: true, cor: MARROM })], { alinh: CEN, antes: 372, depois: 0, linhaExata: 11 }),
      P([tr((obra.cidade_assinatura || "Cascavel") + ", " + cfg.dataAssinatura + ".", { tam: 9.5, neg: true, cor: MARROM })], { alinh: CEN, depois: 22, linhaExata: 11 }),
      P([tr("_____________________________________", { tam: 9.5, cor: MARROM })], { alinh: CEN, depois: 0, linhaExata: 11 })
    ].concat(ass.map(function (t) { return P([tr(t, { tam: 9.5, neg: true, cor: MARROM })], { alinh: CEN, depois: 0, linhaExata: 13 }); }));
    var hTermo = new D.Header({ children: [P([flutua(A.bege, 21.0, 5.9, 0, 0, true, false, "banda"), flutua(A.marca, 10.0, 6.89, 0, 12.0, true, true, "marca"),
      tr("TERMO DE ENCERRAMENTO", { tam: 27, neg: true, cor: MARROM })], { alinh: CEN, antes: 42, depois: 2, recuoEsq: 3.8, recuoDir: 3.8 })] });
    secoes.push(secao(6.55, hTermo, rodape(false), termo, { lados: 1.8 }));

    var doc = new D.Document({
      creator: "STUDIUM", title: "Relatório de Obra " + (obra.nome_exibicao || ""), features: { updateFields: true },
      styles: { default: { document: { run: { font: FONTE, size: 20, color: TEXTO } } },
        paragraphStyles: [{ id: "SumN", name: "SumN", basedOn: "Normal", run: { font: FONTE, size: 23, bold: true, color: "111111" } },
          { id: "SumS", name: "SumS", basedOn: "Normal", run: { font: FONTE, size: 23, color: "111111" } }] },
      sections: secoes
    });
    aoProgredir("Montando o arquivo Word...");
    return D.Packer.toBlob(doc);
  }
  window.E5Docx = { gerar: gerar };
})();
