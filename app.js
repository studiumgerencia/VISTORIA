/* STUDIUM Plataforma | vistoria em campo (offline), clientes e obras, usuários, módulos */
(function () {
  "use strict";
  var CFG = window.CFG;
  var DIAS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
  var MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  var MB_POR_FOTO = 0.6;           // estimativa para o medidor do plano gratuito (1 GB)
  var LIMITE_LEGENDA = 205;        // 3 linhas no relatório
  var CAMPOS_TEC = ["sistema", "diagnostico", "orientacao"];   // campos opcionais por foto (script SQL 04)
  var SISTEMAS_BASE = ["Impermeabilização", "Revestimentos", "Estrutura", "Esquadrias", "Instalações", "Drenagem", "Pintura", "Canteiro de obras"];

  var S = {
    sb: null, user: null, perfil: null, obras: [], clientes: [], perfis: [], logos: {}, clienteSel: null, obraSel: null, menuAberto: false, obraId: null, regs: [], fila: [], edicoes: {},
    minis: new Map(), aba: "inicio", online: navigator.onLine, sincronizando: false, precisaLogin: false,
    mes: new Date(), diaSel: null, msg: "", obraEdit: null, exportando: "", confirmar: null, carregou: false,
    modelos: [], relatorios: [], semScript04: false, rel: null,
    passo: "tipos", tipoSel: null, temTipo: false, novoId: null, detAberto: {}
  };
  var idb = null, pendRender = false, timerRefresh = null;
  var app = document.getElementById("app");

  // ---------------------------------------------------------------- utilidades
  function h(tag, props) {
    var e = document.createElement(tag), p = props || {};
    Object.keys(p).forEach(function (k) {
      var v = p[k];
      if (k === "class") e.className = v;
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v);
      else if (k === "value") e.value = v;
      else if (k === "checked") e.checked = !!v;
      else if (k === "disabled" || k === "multiple") { if (v) e.setAttribute(k, ""); }
      else if (v !== false && v != null) e.setAttribute(k, v);
    });
    for (var i = 2; i < arguments.length; i++) add(e, arguments[i]);
    return e;
  }
  function add(e, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { add(e, x); }); return; }
    e.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  function pad(n) { return String(n).padStart(2, "0"); }
  function diaDe(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parseDia(s) { var p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function segundaDe(dia) { var d = parseDia(dia), w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return d; }
  function ddmm(d) { return pad(d.getDate()) + "/" + pad(d.getMonth() + 1); }
  function sexta(seg) { var f = parseDia(seg); f.setDate(f.getDate() + 4); return f; }
  function rotuloSemana(seg) { var s = parseDia(seg), f = sexta(seg); return "SEMANA " + ddmm(s) + " A " + ddmm(f) + "/" + String(f.getFullYear()).slice(2); }
  function rotuloDia(dia) { var d = parseDia(dia); return DIAS[d.getDay()] + ", " + ddmm(d); }
  function hora(ts) { var d = new Date(ts); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function novoId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); });
  }
  function msgErro(e) { return (e && (e.message || e.error_description || e.error)) || String(e); }
  function guardado(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }

  // ---------------------------------------------------------------- IndexedDB
  function abrirIDB() {
    return new Promise(function (res, rej) {
      var rq = indexedDB.open("vistoria-pwa", 1);
      rq.onupgradeneeded = function () {
        var d = rq.result;
        ["fila", "edicoes", "minis"].forEach(function (n) { d.createObjectStore(n, { keyPath: "id" }); });
        d.createObjectStore("cache", { keyPath: "k" });
      };
      rq.onsuccess = function () { res(rq.result); };
      rq.onerror = function () { rej(rq.error); };
    });
  }
  function tx(store, modo, fn) {
    return new Promise(function (res, rej) {
      var t = idb.transaction(store, modo), r = fn(t.objectStore(store));
      t.oncomplete = function () { res(r && r.result); };
      t.onerror = t.onabort = function () { rej(t.error); };
    });
  }
  var dbPut = function (s, v) { return tx(s, "readwrite", function (st) { return st.put(v); }); };
  var dbDel = function (s, k) { return tx(s, "readwrite", function (st) { return st.delete(k); }); };
  var dbTodos = function (s) { return tx(s, "readonly", function (st) { return st.getAll(); }); };
  var dbGet = function (s, k) { return tx(s, "readonly", function (st) { return st.get(k); }); };

  // ---------------------------------------------------------------- imagem
  function lerDataExif(buf) {
    try {
      var v = new DataView(buf);
      if (v.getUint16(0) !== 0xFFD8) return null;
      var off = 2;
      while (off < v.byteLength - 4) {
        var marker = v.getUint16(off), len = v.getUint16(off + 2);
        if (marker === 0xFFE1 && v.getUint32(off + 4) === 0x45786966) {
          var t = off + 10, le = v.getUint16(t) === 0x4949;
          var g16 = function (o) { return v.getUint16(t + o, le); };
          var g32 = function (o) { return v.getUint32(t + o, le); };
          var ifd0 = g32(4), n = g16(ifd0), exifPtr = 0;
          for (var i = 0; i < n; i++) { if (g16(ifd0 + 2 + i * 12) === 0x8769) exifPtr = g32(ifd0 + 2 + i * 12 + 8); }
          if (!exifPtr) return null;
          var m = g16(exifPtr);
          for (var j = 0; j < m; j++) {
            var e = exifPtr + 2 + j * 12;
            if (g16(e) === 0x9003) {
              var p = g32(e + 8), s = "";
              for (var k = 0; k < 19; k++) s += String.fromCharCode(v.getUint8(t + p + k));
              var r = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(s);
              if (r) return new Date(+r[1], +r[2] - 1, +r[3], +r[4], +r[5], +r[6]);
            }
          }
          return null;
        }
        off += 2 + len;
      }
    } catch (e) { /* sem EXIF */ }
    return null;
  }
  function carregarImg(file) {
    return new Promise(function (res, rej) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () { URL.revokeObjectURL(u); res(im); };
      im.onerror = function () { URL.revokeObjectURL(u); rej(new Error("imagem inválida")); };
      im.src = u;
    });
  }
  function toBlob(c, q) { return new Promise(function (res) { c.toBlob(res, "image/jpeg", q); }); }
  async function reduzir(src, w, h, max, q) {
    var esc = Math.min(1, max / Math.max(w, h)), cw = Math.round(w * esc), ch = Math.round(h * esc);
    var c = document.createElement("canvas"); c.width = cw; c.height = ch;
    c.getContext("2d").drawImage(src, 0, 0, cw, ch);
    var b = await toBlob(c, q);
    c.width = 0; c.height = 0;                       // iPhone: libera a memória do canvas na hora
    if (!b || !b.size) throw new Error("não foi possível reduzir a foto");
    return { blob: b, w: cw, h: ch };
  }
  async function processar(file) {
    var src, w, hh;
    try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); w = src.width; hh = src.height; }
    catch (e) { src = await carregarImg(file); w = src.naturalWidth; hh = src.naturalHeight; }
    var grande, mini;
    try {
      grande = await reduzir(src, w, hh, 2000, 0.82);
      mini = await reduzir(src, w, hh, 360, 0.7);
    } catch (e1) {                                   // tenta de novo menor, antes de desistir
      grande = await reduzir(src, w, hh, 1400, 0.78);
      mini = await reduzir(src, w, hh, 360, 0.7);
    } finally { if (src && src.close) src.close(); }
    var data = null;
    try { data = lerDataExif(await file.slice(0, 131072).arrayBuffer()); } catch (e) { /* ignora */ }
    if (!data) data = file.lastModified ? new Date(file.lastModified) : new Date();
    return { blob: grande.blob, thumb: mini.blob, w: grande.w, h: grande.h, data: data };
  }

  // ---------------------------------------------------------------- dados
  function obraAtual() { return S.obras.find(function (o) { return o.id === S.obraId; }) || null; }
  function ehAdmin() { return !!(S.perfil && S.perfil.papel === "admin"); }
  function caminhoMini(p) { return p.replace(/\.jpg$/, "_t.jpg"); }

  function itensDaObra() {
    var ids = {}, itens = [];
    S.fila.forEach(function (p) { if (p.obra_id === S.obraId) { ids[p.id] = 1; itens.push(Object.assign({ _pend: true }, p)); } });
    S.regs.forEach(function (r) {
      if (r.obra_id === S.obraId && !ids[r.id]) {
        var ed = S.edicoes[r.id];
        itens.push(Object.assign({}, r, ed ? ed.campos : {}));
      }
    });
    itens.sort(function (a, b) { return new Date(a.ts) - new Date(b.ts); });
    return itens;
  }

  async function carregarLocal() {
    S.fila = await dbTodos("fila");
    (await dbTodos("edicoes")).forEach(function (e) { S.edicoes[e.id] = e; });
    var c;
    c = await dbGet("cache", "obras"); if (c) S.obras = c.v;
    c = await dbGet("cache", "perfil"); if (c) S.perfil = c.v;
    c = await dbGet("cache", "regs"); if (c) S.regs = c.v;
    c = await dbGet("cache", "clientes"); if (c) S.clientes = c.v;
    c = await dbGet("cache", "perfis"); if (c) S.perfis = c.v;
    c = await dbGet("cache", "modelos"); if (c) S.modelos = c.v;
    c = await dbGet("cache", "relatorios"); if (c) S.relatorios = c.v;
    (await dbTodos("minis")).forEach(function (m) { S.minis.set(m.id, URL.createObjectURL(m.blob)); });
    S.temAtivoCli = guardado("temAtivoCli") === "1"; S.temTipo = guardado("temTipo") === "1"; S.temFicha = guardado("temFicha") === "1";
    S.tipoSel = guardado("tipoSel") || null;
    var guardada = guardado("obra");
    S.obraId = (S.obras.some(function (o) { return o.id === guardada; }) ? guardada : (S.obras[0] && S.obras[0].id)) || null;
    S.passo = guardado("passo") === "registros" && S.obraId ? "registros" : "tipos";
  }

  async function paginar(consulta) {
    var tudo = [], de = 0, passo = 1000;
    for (;;) {
      var r = await consulta().range(de, de + passo - 1);
      if (r.error) throw r.error;
      tudo = tudo.concat(r.data);
      if (r.data.length < passo) break;
      de += passo;
    }
    return tudo;
  }

  async function carregarNuvem() {
    if (!S.online || !S.sb || !S.user) return;
    try {
      var obras = await paginar(function () { return S.sb.from("obras").select("*").order("nome_exibicao"); });
      var perfil = await S.sb.from("perfis").select("*").eq("user_id", S.user.id).maybeSingle();
      var regs = await paginar(function () { return S.sb.from("registros").select("*").order("ts", { ascending: false }); });
      var clientes = await paginar(function () { return S.sb.from("clientes").select("*").order("razao_social"); });
      var perfis = await paginar(function () { return S.sb.from("perfis").select("*").order("email"); });
      S.obras = obras; S.perfil = perfil.data || S.perfil; S.regs = regs; S.clientes = clientes; S.perfis = perfis;
      try { var sonda3 = await S.sb.from("clientes").select("ativo").limit(1); S.temAtivoCli = !sonda3.error; guardado("temAtivoCli", S.temAtivoCli ? "1" : "0"); } catch (e3) { S.temAtivoCli = false; }
      try { var sonda = await S.sb.from("obras").select("tipo_vistoria").limit(1); S.temTipo = !sonda.error; } catch (e0) { S.temTipo = false; }
      guardado("temTipo", S.temTipo ? "1" : "0");
      try { var sonda2 = await S.sb.from("obras").select("ficha").limit(1); S.temFicha = !sonda2.error; guardado("temFicha", S.temFicha ? "1" : "0"); } catch (e1) { S.temFicha = false; }
      try {
        S.modelos = await paginar(function () { return S.sb.from("modelos_relatorio").select("*").order("criado_em"); });
        S.relatorios = await paginar(function () { return S.sb.from("relatorios").select("*").order("atualizado_em", { ascending: false }); });
        S.semScript04 = false;
        await dbPut("cache", { k: "modelos", v: S.modelos });
        await dbPut("cache", { k: "relatorios", v: S.relatorios });
      } catch (e2) { S.semScript04 = true; }
      await dbPut("cache", { k: "clientes", v: clientes });
      await dbPut("cache", { k: "perfis", v: perfis });
      await dbPut("cache", { k: "obras", v: obras });
      await dbPut("cache", { k: "perfil", v: S.perfil });
      await dbPut("cache", { k: "regs", v: regs });
      if (!S.obras.some(function (o) { return o.id === S.obraId; })) S.obraId = S.obras[0] ? S.obras[0].id : null;
      S.carregou = true;
      render();
      carregarLogos().then(render);
      preencherMinis();
    } catch (e) { S.msg = "Não foi possível atualizar agora: " + msgErro(e); render(); }
  }

  async function preencherMinis() {
    if (!S.online || !S.sb) return;
    var faltam = S.regs.filter(function (r) { return !S.minis.has(r.id) && r.foto_path; }).slice(0, 300);
    for (var i = 0; i < faltam.length; i += 40) {
      var lote = faltam.slice(i, i + 40);
      var r = await S.sb.storage.from("fotos").createSignedUrls(lote.map(function (x) { return caminhoMini(x.foto_path); }), 3600);
      if (r.error) return;
      await Promise.all(r.data.map(async function (it, k) {
        if (!it.signedUrl) return;
        try {
          var blob = await (await fetch(it.signedUrl)).blob();
          await dbPut("minis", { id: lote[k].id, blob: blob });
          S.minis.set(lote[k].id, URL.createObjectURL(blob));
        } catch (e) { /* tenta na próxima */ }
      }));
      render();
    }
  }

  // ---------------------------------------------------------------- sincronização
  function colunaAusente(e) { return !!e && (e.code === "PGRST204" || e.code === "42703" || /schema cache|column/i.test(e.message || "")); }
  // grava campos de um registro; se o script 04 ainda não foi rodado, grava só os campos antigos
  async function gravarCampos(id, campos) {
    var r = await S.sb.from("registros").update(campos).eq("id", id);
    if (r.error && colunaAusente(r.error)) {
      S.semScript04 = true;
      var basicos = {}, n = 0;
      Object.keys(campos).forEach(function (k) { if (CAMPOS_TEC.indexOf(k) < 0) { basicos[k] = campos[k]; n++; } });
      if (!n) return { error: r.error };
      r = await S.sb.from("registros").update(basicos).eq("id", id);
    }
    return r;
  }
  async function subir(caminho, blob) {
    var r = await S.sb.storage.from("fotos").upload(caminho, blob, { contentType: "image/jpeg", upsert: false });
    if (r.error && !(String(r.error.statusCode) === "409" || /exists|Duplicate/i.test(r.error.message || ""))) throw r.error;
  }
  async function enviarItem(it) {
    var cam = it.obra_id + "/" + it.dia + "/" + it.id + ".jpg";
    await subir(cam, it.blob);
    await subir(caminhoMini(cam), it.thumb);
    var linha = {
      id: it.id, obra_id: it.obra_id, dia: it.dia, ts: it.ts, semana: it.semana, local: it.local || "",
      legenda: it.legenda || "", entra: it.entra !== false, foto_path: cam, w: it.w, h: it.h
    };
    var extras = {}, temExtra = false;
    CAMPOS_TEC.forEach(function (c) { if (it[c]) { extras[c] = it[c]; temExtra = true; } });
    var r = await S.sb.from("registros").insert(temExtra ? Object.assign({}, linha, extras) : linha);
    if (r.error && temExtra && colunaAusente(r.error)) { S.semScript04 = true; r = await S.sb.from("registros").insert(linha); }
    if (r.error && r.error.code !== "23505") throw r.error;
  }
  async function sincronizar(manual) {
    if (S.sincronizando || !S.sb) return;
    if (!navigator.onLine) { if (manual) { S.msg = "Sem internet no momento. O envio será feito automaticamente quando voltar."; render(); } return; }
    var ses = await S.sb.auth.getSession();
    if (!ses.data.session) { S.precisaLogin = true; render(); return; }
    S.sincronizando = true; render();
    try {
      var fila = (await dbTodos("fila")).filter(function (x) { return x.estado !== "processando" && x.w; }).sort(function (a, b) { return new Date(a.ts) - new Date(b.ts); });
      for (var i = 0; i < fila.length; i++) {
        var it = fila[i], ref = S.fila.find(function (x) { return x.id === it.id; });
        if (ref) { ref.estado = "enviando"; render(); }
        try {
          await enviarItem(it);
          var atual = S.fila.find(function (x) { return x.id === it.id; }), dif = {};
          if (atual) ["local", "legenda", "sistema", "diagnostico", "orientacao", "entra", "dia", "ts", "semana"].forEach(function (c) {
            if (atual[c] !== undefined && atual[c] !== it[c]) dif[c] = atual[c];     // digitado enquanto a foto estava subindo
          });
          S.fila = S.fila.filter(function (x) { return x.id !== it.id; });      // sem pausa entre a comparação e a retirada da fila
          if (Object.keys(dif).length) await guardarEdicao(it.id, dif);
          await dbDel("fila", it.id);
        } catch (e) {
          it.estado = "falha"; it.erro = msgErro(e); await dbPut("fila", it);
          if (ref) { ref.estado = "falha"; ref.erro = it.erro; }
        }
      }
      var eds = await dbTodos("edicoes");
      for (var j = 0; j < eds.length; j++) {
        var enviado = S.edicoes[eds[j].id], r = await gravarCampos(eds[j].id, eds[j].campos);
        if (!r.error && S.edicoes[eds[j].id] === enviado && JSON.stringify(enviado.campos) === JSON.stringify(eds[j].campos)) { await dbDel("edicoes", eds[j].id); delete S.edicoes[eds[j].id]; }
      }
      S.msg = "";
    } finally { S.sincronizando = false; }
    await carregarNuvem();
    render();
  }

  // ---------------------------------------------------------------- ações
  // junta o dia escolhido com a hora original da foto
  function dataNoDia(dia, data) {
    var p = dia.split("-");
    return new Date(+p[0], +p[1] - 1, +p[2], data.getHours(), data.getMinutes(), data.getSeconds());
  }
  // Os campos de foto ficam fora da tela que é redesenhada: se o app redesenhar enquanto a câmera do iPhone está
  // aberta, um campo recriado perderia a foto tirada sem nenhum aviso.
  var ENT = null;
  function entradasFoto() {
    if (!ENT) {
      ENT = {
        cam: h("input", { type: "file", accept: "image/*", capture: "environment", multiple: true, hidden: true, onchange: aoCapturar }),
        gal: h("input", { type: "file", accept: "image/*", multiple: true, hidden: true, onchange: aoCapturar, "data-galeria": "1" })
      };
      document.body.append(ENT.cam, ENT.gal);
    }
    return ENT;
  }
  var filaProc = Promise.resolve();                  // uma foto de cada vez (memória do iPhone)
  async function dataRapida(file) {
    var d = null;
    try { d = lerDataExif(await file.slice(0, 131072).arrayBuffer()); } catch (e) { /* ignora */ }
    return d || (file.lastModified ? new Date(file.lastModified) : new Date());
  }
  // reduz a foto guardada; se falhar, o original continua guardado e a falha aparece no cartão
  async function finalizarItem(it) {
    try {
      var f = await processar(it.blob);
      var ref = S.fila.find(function (x) { return x.id === it.id; });
      if (!ref) return true;
      if (ref._u) { try { URL.revokeObjectURL(ref._u); } catch (e) { /* ok */ } ref._u = null; }
      ref.blob = f.blob; ref.thumb = f.thumb; ref.w = f.w; ref.h = f.h; ref.estado = "pendente"; ref.erro = "";
      await dbPut("fila", Object.assign({}, ref, { _u: undefined }));
      return true;
    } catch (e) {
      var r2 = S.fila.find(function (x) { return x.id === it.id; });
      if (r2) { r2.estado = "falha"; r2.erro = "Não foi possível preparar a foto: " + msgErro(e); await dbPut("fila", Object.assign({}, r2, { _u: undefined })); }
      return false;
    }
  }
  async function aoCapturar(ev) {
    var arqs = Array.prototype.slice.call(ev.target.files || []);
    var diaForcado = ev.target.dataset && ev.target.dataset.galeria ? S.diaGal : "";
    ev.target.value = "";
    if (!arqs.length || !S.obraId) return;
    var obraId = S.obraId, novosIds = [], tsAnt = 0;
    // 1) guarda o original de cada foto NA HORA, antes de qualquer processamento
    for (var i = 0; i < arqs.length; i++) {
      try {
        var data = await dataRapida(arqs[i]);
        if (diaForcado) data = dataNoDia(diaForcado, data);
        // a ordem escolhida vale: se a hora lida da foto não for maior que a da anterior (fotos sem data, ou com a data do
        // carregamento), a foto fica 1 segundo depois da anterior. Assim o lote entra na ordem em que foi selecionado.
        if (i > 0 && data.getTime() <= tsAnt) data = new Date(tsAnt + 1000);
        tsAnt = data.getTime();
        var dia = diaDe(data);
        var item = {
          id: novoId(), obra_id: obraId, dia: dia, ts: data.toISOString(), semana: diaDe(segundaDe(dia)),
          local: "", legenda: "", sistema: "", diagnostico: "", orientacao: "", entra: true, blob: arqs[i], thumb: arqs[i], w: 0, h: 0, estado: "processando"
        };
        await dbPut("fila", item);
        S.fila.push(item); novosIds.push(item.id);
      } catch (e) { S.msg = "Não foi possível guardar uma das fotos: " + msgErro(e) + " Tire de novo."; }
    }
    if (diaForcado) { S.diaGal = ""; }
    var novos = S.fila.filter(function (x) { return x.obra_id === obraId; }).sort(function (a, b) { return new Date(b.ts) - new Date(a.ts); });
    S.novoId = novos[0] ? novos[0].id : null;
    render();
    // 2) reduz em segundo plano, uma por vez, e envia
    novosIds.forEach(function (id) {
      filaProc = filaProc.then(async function () {
        var it = S.fila.find(function (x) { return x.id === id; });
        if (it && it.estado === "processando") { await finalizarItem(it); render(); }
      });
    });
    filaProc = filaProc.then(function () { sincronizar(); });
  }
  // se o app foi fechado no meio do processamento, retoma de onde parou
  function retomarProcessamento() {
    S.fila.filter(function (x) { return x.estado === "processando" || (x.estado === "falha" && !x.w); }).forEach(function (it) {
      filaProc = filaProc.then(async function () { await finalizarItem(it); render(); });
    });
    filaProc = filaProc.then(function () { sincronizar(); });
  }
  var timersPush = {};
  function agendarPush(id) {          // envia a edição ao Supabase sem pressa; se falhar, a edição continua guardada no aparelho
    clearTimeout(timersPush[id]);
    timersPush[id] = setTimeout(async function () {
      var ed = S.edicoes[id];
      if (!ed || !S.online || !S.sb || S.fila.some(function (x) { return x.id === id; })) return;
      try {
        var u = await gravarCampos(id, ed.campos);
        if (!u.error && S.edicoes[id] === ed) { await dbDel("edicoes", id); delete S.edicoes[id]; }
      } catch (e) { /* tenta de novo na próxima sincronização */ }
    }, 1500);
  }
  async function guardarEdicao(id, campos) {
    var ed = S.edicoes[id] || { id: id, campos: {} };
    Object.assign(ed.campos, campos); S.edicoes[id] = ed;
    await dbPut("edicoes", ed);
  }
  async function editarCampo(it, campo, valor) {
    var campos = typeof campo === "object" ? campo : (function () { var o = {}; o[campo] = valor; return o; })();
    var p = S.fila.find(function (x) { return x.id === it.id; });
    if (p) {                                     // foto ainda na fila de envio: grava na própria fila
      Object.assign(p, campos); await dbPut("fila", p);
      return;
    }
    var r = S.regs.find(function (x) { return x.id === it.id; });   // foto já enviada (ou enviada enquanto você digitava)
    if (r) Object.assign(r, campos);
    await guardarEdicao(it.id, campos);
    agendarPush(it.id);
  }
  // ---- ordem das fotos: a ordem do relatório é a hora (ts) da foto; reordenar = ajustar a hora entre as vizinhas
  function calcularTs(cron, idMovido) {                 // cron: fotos do dia em ordem cronológica, já com a foto no novo lugar
    var t = cron.map(function (x) { return new Date(x.ts).getTime(); }), p = cron.findIndex(function (x) { return x.id === idMovido; }), res = {};
    var lo = p > 0 ? t[p - 1] : null, hi = p < cron.length - 1 ? t[p + 1] : null, novo;
    if (lo !== null && hi !== null) novo = hi - lo >= 2 ? lo + Math.floor((hi - lo) / 2) : null;
    else if (lo !== null) novo = lo + 1000;
    else if (hi !== null) novo = hi - 1000;
    else novo = t[p];
    if (novo !== null) { if (novo !== t[p]) res[idMovido] = new Date(novo).toISOString(); return res; }
    var base = Math.min.apply(null, t);                 // sem espaço entre as vizinhas: refaz a sequência, de 1 em 1 segundo
    cron.forEach(function (x, i) { var v = base + i * 1000; if (v !== t[i]) res[x.id] = new Date(v).toISOString(); });
    return res;
  }
  function fotosDoDia(dia) { return itensDaObra().filter(function (x) { return x.dia === dia; }).reverse(); }   // mais recente primeiro, como na tela
  async function moverFoto(id, dia, novoIdx) {
    var vis = fotosDoDia(dia), i = vis.findIndex(function (x) { return x.id === id; });
    if (i < 0) return;
    novoIdx = Math.max(0, Math.min(vis.length - 1, novoIdx));
    if (i === novoIdx) return;
    var it = vis.splice(i, 1)[0]; vis.splice(novoIdx, 0, it);
    var cron = vis.slice().reverse(), mud = calcularTs(cron, id);
    for (var k = 0; k < cron.length; k++) if (mud[cron[k].id]) await editarCampo(cron[k], { ts: mud[cron[k].id] });
    S.novoId = id;
    render();
    if (S.online) sincronizar();
  }
  var ARR = null;
  function iniciarArraste(e, it) {
    var card = document.getElementById("reg-" + it.id);
    if (!card || ARR) return;
    e.preventDefault();
    var cartas = Array.prototype.slice.call(document.querySelectorAll('.cartao.reg[data-dia="' + it.dia + '"]'));
    ARR = { it: it, card: card, cartas: cartas, y0: e.clientY, sc0: window.scrollY, y: e.clientY, de: cartas.indexOf(card), alvo: cartas.indexOf(card), raf: 0 };
    S.arrastando = true; card.classList.add("arrastando");
    try { e.target.setPointerCapture(e.pointerId); } catch (x) { /* ok */ }
    window.addEventListener("pointermove", moverArraste, { passive: false });
    window.addEventListener("pointerup", soltarArraste);
    window.addEventListener("pointercancel", soltarArraste);
    quadroArraste();
  }
  function moverArraste(e) { if (ARR) { ARR.y = e.clientY; e.preventDefault(); } }
  function quadroArraste() {
    var st = ARR; if (!st) return;
    if (st.y < 90) window.scrollBy(0, -14); else if (st.y > window.innerHeight - 90) window.scrollBy(0, 14);   // rola perto da borda
    st.card.style.transform = "translateY(" + (st.y - st.y0 + (window.scrollY - st.sc0)) + "px)";
    var r = st.card.getBoundingClientRect(), centro = r.top + r.height / 2;
    var outros = st.cartas.filter(function (c) { return c !== st.card; }), alvo = 0;
    outros.forEach(function (c) { var q = c.getBoundingClientRect(); if (q.top + q.height / 2 < centro) alvo++; });
    st.alvo = alvo;
    outros.forEach(function (c, k) { c.classList.toggle("ins-antes", k === alvo); c.classList.toggle("ins-depois", alvo === outros.length && k === outros.length - 1); });
    st.raf = requestAnimationFrame(quadroArraste);
  }
  function soltarArraste(e) {
    var st = ARR; if (!st) return;
    cancelAnimationFrame(st.raf); ARR = null; S.arrastando = false;
    window.removeEventListener("pointermove", moverArraste);
    window.removeEventListener("pointerup", soltarArraste);
    window.removeEventListener("pointercancel", soltarArraste);
    st.card.style.transform = ""; st.card.classList.remove("arrastando");
    st.cartas.forEach(function (c) { c.classList.remove("ins-antes", "ins-depois"); });
    if (e && e.type === "pointerup" && st.alvo !== st.de) moverFoto(st.it.id, st.it.dia, st.alvo); else render();
  }
  function controleOrdem(it) {
    var vis = fotosDoDia(it.dia), i = vis.findIndex(function (x) { return x.id === it.id; });
    return h("span", { class: "ord" },
      h("button", { class: "bt sec pe", title: "Subir", disabled: i <= 0, onclick: function () { moverFoto(it.id, it.dia, i - 1); } }, "▲"),
      h("button", { class: "bt sec pe", title: "Descer", disabled: i < 0 || i >= vis.length - 1, onclick: function () { moverFoto(it.id, it.dia, i + 1); } }, "▼"),
      h("span", { class: "alca", title: "Segure e arraste para mudar a ordem", onpointerdown: function (e) { iniciarArraste(e, it); } }, "⠿"));
  }
  async function moverParaDia(itens, novoDia) {
    if (!novoDia) { S.msg = "Escolha o novo dia antes de mover."; render(); return; }
    for (var i = 0; i < itens.length; i++) {
      var it = itens[i], nova = dataNoDia(novoDia, new Date(it.ts));
      await editarCampo(it, { dia: novoDia, ts: nova.toISOString(), semana: diaDe(segundaDe(novoDia)) });
    }
    S.moverDia = null; S.msg = itens.length + " foto(s) movida(s) para " + rotuloDia(novoDia) + ".";
    render();
    if (S.online) sincronizar();
  }
  function confirmar(chave, fn) {
    if (S.confirmar === chave) { S.confirmar = null; fn(); return; }
    S.confirmar = chave; render();
    setTimeout(function () { if (S.confirmar === chave) { S.confirmar = null; render(); } }, 4000);
  }
  async function remover(it) {
    if (it._pend) {
      await dbDel("fila", it.id); S.fila = S.fila.filter(function (x) { return x.id !== it.id; }); render(); return;
    }
    if (!ehAdmin() || !S.online) { S.msg = "Só a administradora apaga fotos já enviadas, com internet."; render(); return; }
    var r = await S.sb.from("registros").delete().eq("id", it.id);
    if (r.error) { S.msg = "Erro ao apagar: " + msgErro(r.error); render(); return; }
    await S.sb.storage.from("fotos").remove([it.foto_path, caminhoMini(it.foto_path)]);
    S.regs = S.regs.filter(function (x) { return x.id !== it.id; });
    await dbPut("cache", { k: "regs", v: S.regs });
    await dbDel("minis", it.id); S.minis.delete(it.id);
    render();
  }
  async function abrirVisor(it) {
    var url = null;
    if (it._pend) url = URL.createObjectURL(it.blob);
    else if (S.online && S.sb) {
      var r = await S.sb.storage.from("fotos").createSignedUrl(it.foto_path, 600);
      if (r.data) url = r.data.signedUrl;
    }
    if (!url) url = S.minis.get(it.id);
    if (!url) { S.msg = "Foto completa indisponível sem internet."; render(); return; }
    var v = h("div", { id: "visor", onclick: function () { v.remove(); } }, h("img", { src: url }));
    document.body.append(v);
  }

  // ---------------------------------------------------------------- exportação
  function baixar(blob, nome) {
    var a = h("a", { href: URL.createObjectURL(blob), download: nome });
    document.body.append(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
  }
  function csvCel(v) { v = v == null ? "" : String(v); return '"' + v.replace(/"/g, '""') + '"'; }
  async function exportar(de, ate, rel) {
    var obra = obraAtual();
    if (!obra) return;
    if (!S.online) { S.msg = "A exportação precisa de internet."; render(); return; }
    var pend = S.fila.filter(function (p) { return p.obra_id === obra.id && p.dia >= de && p.dia <= ate; }).length;
    var regs = S.regs.filter(function (r) { return r.obra_id === obra.id && r.dia >= de && r.dia <= ate; })
      .sort(function (a, b) { return new Date(a.ts) - new Date(b.ts); });
    if (!regs.length) { S.msg = "Não há fotos enviadas nesse período."; render(); return; }
    var semanas = {};
    regs.forEach(function (r) { (semanas[r.semana] = semanas[r.semana] || []).push(r); });
    var chaves = Object.keys(semanas).sort();
    var zip = new JSZip(), linhas = ["pasta;ordem;arquivo;dia;hora;local;legenda;entra_no_relatorio;obra;sistema;diagnostico;orientacao"];
    var total = regs.filter(function (r) { return r.entra; }).length, feitas = 0;
    S.exportando = "Preparando..."; render();
    for (var i = 0; i < chaves.length; i++) {
      var seg = chaves[i], lista = semanas[seg], ultDia = lista.map(function (r) { return r.dia; }).sort().pop(), pasta = "2." + (i + 1) + "_" + seg + "_" + ultDia, n = 0;
      var comFoto = lista.filter(function (r) { return r.entra; });
      for (var k = 0; k < comFoto.length; k += 40) {
        var lote = comFoto.slice(k, k + 40);
        var su = await S.sb.storage.from("fotos").createSignedUrls(lote.map(function (r) { return r.foto_path; }), 1800);
        if (su.error) { S.exportando = ""; S.msg = "Erro ao preparar fotos: " + msgErro(su.error); render(); return; }
        for (var m = 0; m < lote.length; m++) {
          var r = lote[m]; n++;
          var nome = String(n).padStart(3, "0") + "_" + hora(r.ts).replace(":", "") + "_" + r.id.slice(0, 8) + ".jpg";
          try { zip.file(pasta + "/" + nome, await (await fetch(su.data[m].signedUrl)).blob()); r._arq = nome; }
          catch (e) { S.exportando = ""; S.msg = "Falha ao baixar uma foto. Tente novamente."; render(); return; }
          feitas++; S.exportando = "Baixando fotos " + feitas + " de " + total; render();
        }
      }
      var ordem = 0;
      lista.forEach(function (r) {
        if (r._arq) ordem++;
        linhas.push([pasta, r._arq ? ordem : "", r._arq || "", r.dia, hora(r.ts), r.local, r.legenda, r.entra ? "sim" : "nao", obra.id, r.sistema || "", r.diagnostico || "", r.orientacao || ""].map(csvCel).join(";"));
      });
    }
    zip.file("registros.csv", "﻿" + linhas.join("\r\n"));
    zip.file("obra.json", JSON.stringify(obra, null, 2));
    zip.file("pacote.json", JSON.stringify({ exportado_em: new Date().toISOString(), exportado_dia: diaDe(new Date()), versao: CFG.VERSAO }));
    if (rel) {
      var mdl = S.modelos.find(function (x) { return x.id === rel.modelo_id; }) || {};
      zip.file("relatorio.json", JSON.stringify({
        status: rel.status, modelo: mdl, tema: rel.tema, periodo_ini: rel.periodo_ini, periodo_fim: rel.periodo_fim,
        usar_item4: rel.usar_item4, conteudo: rel.conteudo
      }, null, 2));
    }
    var imgs = [["capa", obra.imagem_capa], ["mapa", obra.imagem_mapa], ["logo", (obra.ficha || {}).logo_path], ["fig1", (obra.ficha || {}).fig1_path], ["fig2", (obra.ficha || {}).fig2_path]];
    for (var q = 0; q < imgs.length; q++) {
      var cam = imgs[q][1];
      if (!cam) continue;
      var u = await S.sb.storage.from("fotos").createSignedUrl(cam, 600);
      if (u.data) { try { zip.file("obra/" + imgs[q][0] + cam.slice(cam.lastIndexOf(".")), await (await fetch(u.data.signedUrl)).blob()); } catch (e) { /* segue */ } }
    }
    S.exportando = "Compactando..."; render();
    var blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
    baixar(blob, "pacote_" + obra.id + "_" + de + "_a_" + ate + ".zip");
    marcarExportadas(obra.id, regs);
    S.exportando = "";
    S.msg = "Pacote baixado (" + total + " fotos no relatório)." + (pend ? " Atenção: " + pend + " foto(s) ainda pendente(s) de envio ficaram de fora." : "");
    render();
  }

  // ---------------------------------------------------------------- telas
  // ---------------------------------------------------------------- estrutura (menu lateral)
  var MENU = [
    { sec: "PRINCIPAL", itens: [{ id: "inicio", rot: "Início" }] },
    { sec: "VISTORIA", mod: "vistoria", itens: [{ id: "regs", rot: "Registros de campo" }, { id: "painel", rot: "Painel de vistorias" }, { id: "relatorios", rot: "Relatórios" }, { id: "clientes", rot: "Clientes e obras" }] },
    { sec: "E5 ENGENHARIA", mod: "vistoria", itens: [{ id: "e5", rot: "Obras E5" }] },
    { sec: "MANUAL", mod: "manual", itens: [{ id: "manual", rot: "Manual de uso", breve: 1 }, { id: "plano", rot: "Plano de manutenção", breve: 1 }, { id: "memorial", rot: "Memorial de acabamentos", breve: 1 }, { id: "asbuilt", rot: "As built", breve: 1 }] },
    { sec: "LAUDO", mod: "laudo", itens: [{ id: "laudo", rot: "Laudos", breve: 1 }] },
    { sec: "SISTEMA", itens: [{ id: "usuarios", rot: "Usuários", admin: 1 }, { id: "conta", rot: "Conta" }] }
  ];
  var ROTAS_OBRA = { regs: 1, painel: 1, relatorios: 1 };
  function comSeletorObra() { return ROTAS_OBRA[S.aba] && (S.aba !== "regs" || S.passo === "registros"); }
  function temModulo(m) {
    if (!m || !S.perfil) return true;
    return S.perfil.papel === "admin" || (S.perfil.modulos || []).indexOf(m) >= 0;
  }
  function tituloDe(id) {
    var t = "";
    MENU.forEach(function (s) { s.itens.forEach(function (i) { if (i.id === id) t = i.rot; }); });
    return t;
  }
  function irPara(id) {
    S.aba = id; S.menuAberto = false; S.clienteSel = null; S.obraSel = null; S.msg = "";
    try { history.replaceState(null, "", "#/" + id); } catch (e) { /* ignora */ }
    render(); window.scrollTo(0, 0);
  }
  function garantirContexto(e5) {   // obra do contexto certo: E5 de um lado, demais vistorias do outro
    var cur = obraAtual();
    if (cur && (tipoDe(cur) === "obra") !== e5) {
      var alt = S.obras.find(function (o) { return o.ativa !== false && (tipoDe(o) === "obra") === e5; });
      S.obraId = alt ? alt.id : null; guardado("obra", S.obraId || ""); S.rel = null;
    }
  }
  function lateral() {
    var blocos = [];
    MENU.forEach(function (sec) {
      if (!temModulo(sec.mod)) return;
      var itens = sec.itens.filter(function (i) { return !i.admin || ehAdmin(); });
      if (!itens.length) return;
      blocos.push(h("div", { class: "sec" }, sec.sec));
      itens.forEach(function (i) {
        blocos.push(h("button", { class: "item" + (S.aba === i.id ? " at" : ""), onclick: function () { if (i.id !== "e5") garantirContexto(false); if (i.id === "regs") { S.passo = "tipos"; guardado("passo", "tipos"); } irPara(i.id); } }, i.rot, i.breve ? h("span", { class: "breve" }, "em breve") : null));
      });
    });
    return h("aside", { class: "lateral" + (S.menuAberto ? " aberta" : "") },
      h("div", { class: "logo" }, "STUDIUM", h("small", {}, "Soluções em Engenharia")),
      h("div", { class: "itens" }, blocos),
      h("div", { class: "usuario" }, S.user ? S.user.email : "", h("br"), h("small", {}, S.perfil ? S.perfil.papel : "")));
  }
  function cabecalho() {
    var pend = S.fila.length, comObra = comSeletorObra();
    return h("header", {},
      h("button", { class: "hamb", "aria-label": "Menu", onclick: function () { S.menuAberto = !S.menuAberto; render(); } }, "☰"),
      h("strong", { class: "tit" + (comObra ? " curto" : "") }, S.aba === "regs" ? "Vistoria" : tituloDe(S.aba)),
      comObra ? h("select", {
        "aria-label": "Obra", onchange: function (e) { S.obraId = e.target.value; guardado("obra", S.obraId); S.rel = null; render(); }
      }, S.obras.filter(function (o) { var cur = obraAtual(), e5 = !!(cur && tipoDe(cur) === "obra"); return (o.ativa !== false || o.id === S.obraId) && (S.aba === "relatorios" ? (!cur || tipoDe(o) === tipoDe(cur)) : ((tipoDe(o) === "obra") === e5)); }).map(function (o) { return h("option", { value: o.id, selected: o.id === S.obraId ? "" : null }, o.nome_exibicao); })) : h("span", { class: "esp" }),
      h("span", { class: "pill " + (S.online ? "on" : "off") }, (S.online ? "Online" : "Offline") + (pend ? " · " + pend + " a enviar" : "")));
  }
  function navegacao() {
    var abas = [];
    if (temModulo("vistoria")) abas.push(["regs", "Vistoria"], ["painel", "Painel"]); else abas.push(["inicio", "Início"]);
    var nav = h("nav", {}, abas.map(function (a) {
      return h("button", { class: S.aba === a[0] ? "at" : "", onclick: function () { if (S.aba === "e5" || a[0] !== "inicio") garantirContexto(false); irPara(a[0]); } }, a[1]);
    }));
    nav.append(h("button", { class: S.menuAberto ? "at" : "", onclick: function () { S.menuAberto = !S.menuAberto; render(); } }, "Menu"));
    return nav;
  }

  function detalhesTecnicos(it) {
    function area(campo, rotulo) {
      var t = h("textarea", {
        rows: 2, maxlength: 1500, placeholder: rotulo, value: it[campo] || "", "aria-label": rotulo,
        oninput: function (e) { editarCampo(it, campo, e.target.value); },
        onblur: function (e) { editarCampo(it, campo, e.target.value); }
      });
      return t;
    }
    var preenchido = !!(it.diagnostico || it.orientacao);
    return h("details", { class: "tec", open: (preenchido || S.detAberto[it.id]) ? "" : null, ontoggle: function (e) { S.detAberto[it.id] = e.target.open; } },
      h("summary", {}, "Diagnóstico e orientação (opcional)" + (preenchido ? " ✓" : "")),
      area("diagnostico", "Diagnóstico (o que você constatou e a causa provável, ditado)"),
      area("orientacao", "Orientação (o que foi orientado ou recomendado, ditado)"));
  }
  function cartaoRegistro(it) {
    var mini = it._pend ? null : S.minis.get(it.id);
    var url = it._pend ? (it._u = it._u || URL.createObjectURL(it.thumb)) : mini;
    var tag = it._pend ? (it.estado === "falha" ? h("span", { class: "tag fal", title: it.erro || "" }, "Falha") : h("span", { class: "tag pen" }, it.estado === "processando" ? "Preparando..." : (it.estado === "enviando" ? "Enviando..." : "A enviar"))) : h("span", { class: "tag env" }, "Enviada");
    var cont = h("div", { class: "cont" }, (it.legenda || "").length + "/" + LIMITE_LEGENDA);
    var ta = h("textarea", {
      placeholder: "Legenda (toque no microfone do teclado para ditar)", maxlength: 400, value: it.legenda || "",
      oninput: function (e) {
        var n = e.target.value.length; cont.textContent = n + "/" + LIMITE_LEGENDA; cont.className = "cont" + (n > LIMITE_LEGENDA ? " ex" : "");
        editarCampo(it, "legenda", e.target.value);
      },
      onblur: function (e) { editarCampo(it, "legenda", e.target.value); }
    });
    var chave = "rm" + it.id;
    return h("div", { class: "cartao reg", id: "reg-" + it.id, "data-dia": it.dia },
      url ? h("img", { class: "mini", src: url, alt: "Foto", onclick: function () { abrirVisor(it); } }) : h("div", { class: "mini", onclick: function () { abrirVisor(it); } }, "foto"),
      h("div", {},
        h("div", { class: "meta" }, hora(it.ts), tag, it.estado === "falha" && it.erro ? h("span", { class: "erro" }, it.erro) : null, controleOrdem(it)),
        h("input", {
          type: "text", placeholder: "Pavimento ou local (ex.: Térreo, 1º pavimento, torre B)", value: it.local || "", "aria-label": "Local",
          oninput: function (e) { editarCampo(it, "local", e.target.value); },
          onchange: function (e) { editarCampo(it, "local", e.target.value); }
        }),
        h("input", {
          type: "text", list: "lista-sistemas", placeholder: "Sistema ou ambiente (ex.: Impermeabilização)", value: it.sistema || "", "aria-label": "Sistema ou ambiente",
          oninput: function (e) { editarCampo(it, "sistema", e.target.value); },
          onchange: function (e) { editarCampo(it, "sistema", e.target.value.trim()); }
        }),
        ta, cont,
        detalhesTecnicos(it),
        h("div", { class: "rod" },
          h("label", { class: "chk" }, h("input", { type: "checkbox", checked: it.entra !== false, onchange: function (e) { editarCampo(it, "entra", e.target.checked); } }), "Entra no relatório"),
          (it._pend || ehAdmin()) ? h("button", { class: "bt sec pe perigo", onclick: function () { confirmar(chave, function () { remover(it); }); } }, S.confirmar === chave ? "Confirmar?" : "Remover") : null)));
  }

  // ---------------------------------------------------------------- Vistoria: tipo > obra > registros de campo
  function ultimaVistoria(obraId) {
    var d = "";
    S.regs.forEach(function (r) { if (r.obra_id === obraId && r.dia > d) d = r.dia; });
    S.fila.forEach(function (r) { if (r.obra_id === obraId && r.dia > d) d = r.dia; });
    return d;
  }
  function irParaPasso(p) { S.passo = p; guardado("passo", p); S.msg = ""; render(); window.scrollTo(0, 0); }
  function abrirObra(o) {
    S.obraId = o.id; guardado("obra", o.id); S.rel = null; irParaPasso("registros");
  }
  function telaVistoria() {
    if (S.passo === "registros" && obraAtual()) return telaRegistros();
    var ativas = S.obras.filter(function (o) { return o.ativa !== false; });
    if (S.passo === "obras" && S.tipoSel) {
      var tipo = TIPOS.find(function (t) { return t.id === S.tipoSel; }) || TIPOS[1];
      var lista = ativas.filter(function (o) { return tipoDe(o) === tipo.id; });
      return h("main", {},
        h("button", { class: "bt sec pe", onclick: function () { irParaPasso("tipos"); } }, "‹ Tipos de vistoria"),
        h("h2", {}, tipo.rot),
        !S.temTipo && tipo.id !== "fiscalizacao" ? h("div", { class: "aviso" }, "Para separar as obras por tipo, rode o script 05 no Supabase e escolha o tipo em Clientes e obras.") : null,
        lista.length ? lista.map(function (o) {
          var ult = ultimaVistoria(o.id), pend = S.fila.filter(function (p) { return p.obra_id === o.id; }).length, cli = S.clientes.find(function (c) { return c.id === o.cliente_id; });
          var logo = cli && S.logos[cli.id];
          return h("div", { class: "cartao obra-sel", onclick: function () { abrirObra(o); } },
            logo ? h("img", { class: "logo-c", src: logo, alt: "" }) : h("div", { class: "logo-c ini" }, (o.nome_exibicao || "?").charAt(0)),
            h("div", { class: "ob-txt" }, h("strong", {}, o.nome_exibicao), h("div", { class: "mut" }, (o.cliente || "") + (ult ? " · última vistoria " + dataBR(ult).slice(0, 5) : " · sem fotos ainda")),
              pend ? h("span", { class: "tag pen" }, pend + " a enviar") : null),
            h("span", { class: "seta" }, "›"));
        }) : h("p", { class: "mut" }, "Nenhuma obra ativa neste tipo. Cadastre ou ative em Clientes e obras."));
    }
    return h("main", {},
      S.msg ? h("div", { class: "aviso" }, S.msg) : null,
      h("h2", {}, "Vistoria"),
      h("p", { class: "mut" }, "Escolha o tipo de serviço."),
      TIPOS.filter(function (t) { return t.id !== "obra"; }).map(function (t) {
        var n = ativas.filter(function (o) { return tipoDe(o) === t.id; }).length;
        return h("div", { class: "cartao obra-sel", onclick: function () { S.tipoSel = t.id; guardado("tipoSel", t.id); irParaPasso("obras"); } },
          h("div", { class: "ob-txt" }, h("strong", {}, t.rot), h("div", { class: "mut" }, n + (n === 1 ? " obra ativa" : " obras ativas"))),
          h("span", { class: "seta" }, "›"));
      }));
  }

  // fotos já incluídas em algum pacote baixado neste aparelho (trava o "apagar todas as fotos da vistoria")
  function lerExportadas(obraId) {
    try { return JSON.parse(guardado("exp_" + obraId) || "{}") || {}; } catch (e) { return {}; }
  }
  function marcarExportadas(obraId, regs) {
    var m = lerExportadas(obraId);
    regs.forEach(function (r) { m[r.id] = 1; });
    guardado("exp_" + obraId, JSON.stringify(m));
  }
  // Só a administradora, dentro da própria obra, com internet. Exige pacote baixado e a palavra APAGAR.
  async function apagarFotosDaObra() {
    var obra = obraAtual();
    if (!obra || !ehAdmin() || !S.online) { S.msg = "Só a administradora apaga fotos já enviadas, com internet."; render(); return; }
    var regs = S.regs.filter(function (r) { return r.obra_id === obra.id; });
    if (!regs.length) { S.msg = "Não há fotos enviadas nesta obra."; render(); return; }
    var exp = lerExportadas(obra.id), faltam = regs.filter(function (r) { return !exp[r.id]; });
    if (faltam.length && !S.confirmouDrive) {
      S.msg = "Trava de segurança: " + faltam.length + " de " + regs.length + " foto(s) ainda não estão em nenhum pacote baixado neste aparelho. Baixe o pacote (Exportar semana) e tente de novo.";
      S.apagarTudo = false; render(); return;
    }
    S.apagando = "Apagando...";  render();
    var ids = regs.map(function (r) { return r.id; }), caminhos = [];
    regs.forEach(function (r) { if (r.foto_path) { caminhos.push(r.foto_path); caminhos.push(caminhoMini(r.foto_path)); } });
    for (var i = 0; i < ids.length; i += 100) {
      var d = await S.sb.from("registros").delete().in("id", ids.slice(i, i + 100));
      if (d.error) { S.apagando = ""; S.msg = "Erro ao apagar: " + msgErro(d.error); render(); return; }
    }
    for (var j = 0; j < caminhos.length; j += 100) await S.sb.storage.from("fotos").remove(caminhos.slice(j, j + 100));
    var set = {}; ids.forEach(function (x) { set[x] = 1; });
    S.regs = S.regs.filter(function (x) { return !set[x.id]; });
    await dbPut("cache", { k: "regs", v: S.regs });
    for (var k = 0; k < ids.length; k++) {
      await dbDel("minis", ids[k]); S.minis.delete(ids[k]);
      if (S.edicoes[ids[k]]) { await dbDel("edicoes", ids[k]); delete S.edicoes[ids[k]]; }
    }
    guardado("exp_" + obra.id, "{}");
    S.apagando = ""; S.apagarTudo = false; S.confirmouDrive = false;
    S.msg = ids.length + " foto(s) apagada(s). Espaço liberado no app.";
    render();
  }

  function telaRegistros() {
    var itens = itensDaObra(), semanas = {};
    itens.forEach(function (it) { ((semanas[it.semana] = semanas[it.semana] || {})[it.dia] = semanas[it.semana][it.dia] || []).push(it); });
    var blocos = [];
    Object.keys(semanas).sort().reverse().forEach(function (seg) {
      blocos.push(h("div", { class: "semana" }, h("span", {}, rotuloSemana(seg)),
        h("button", { onclick: function () { exportar(seg, diaDe(new Date(sexta(seg).getTime() + 2 * 86400000))); }, disabled: !!S.exportando }, "Exportar semana")));
      Object.keys(semanas[seg]).sort().reverse().forEach(function (dia) {
        blocos.push(h("div", { class: "dia" }, rotuloDia(dia) + " (" + semanas[seg][dia].length + ")",
          h("button", { class: "bt sec pe", style: "margin-left:8px;padding:2px 8px;font-size:12px", onclick: function () { S.moverDia = S.moverDia === dia ? null : dia; render(); } }, "Alterar dia")));
        if (S.moverDia === dia) {
          var inMover = h("input", { type: "date", value: dia });
          blocos.push(h("div", { class: "cartao" },
            h("p", { class: "mut" }, "Move as " + semanas[seg][dia].length + " fotos deste dia para outro dia. A hora de cada foto é mantida."),
            h("div", { class: "linha" }, h("div", { class: "campo" }, h("label", {}, "Novo dia"), inMover),
              h("button", { class: "bt", onclick: function () { moverParaDia(semanas[seg][dia].slice(), inMover.value); } }, "Mover"))));
        }
        semanas[seg][dia].slice().reverse().forEach(function (it) { blocos.push(cartaoRegistro(it)); });   // mais recente primeiro
      });
    });
    var usados = {};
    SISTEMAS_BASE.forEach(function (x) { usados[x] = 1; });
    S.regs.concat(S.fila).forEach(function (r) { if (r.sistema) usados[r.sistema] = 1; });
    var dl = h("datalist", { id: "lista-sistemas" }, Object.keys(usados).sort().map(function (x) { return h("option", { value: x }); }));
    var cam = entradasFoto().cam, gal = entradasFoto().gal;
    var inDiaGal = h("input", { type: "date", value: S.diaGal || "", max: diaDe(new Date()), onchange: function (e) { S.diaGal = e.target.value; } });
    var ob = obraAtual();
    return h("main", {},
      S.msg ? h("div", { class: "aviso" }, S.msg) : null,
      h("button", { class: "bt sec pe", onclick: function () { irParaPasso(S.tipoSel ? "obras" : "tipos"); } }, "‹ Trocar obra" + (ob ? " (" + ob.nome_exibicao + ")" : "")),
      S.semScript04 ? h("div", { class: "aviso" }, "Sistema, diagnóstico e orientação ainda não são salvos na nuvem: falta rodar o script 04 no Supabase. Até lá, a foto e a legenda continuam sendo enviadas normalmente.") : null,
      dl,
      h("div", { class: "linha" },
        h("button", { class: "bt", onclick: function () { cam.click(); } }, "Tirar foto"),
        h("button", { class: "bt sec", onclick: function () { gal.click(); } }, "Da galeria")),
      h("div", { class: "campo", style: "margin-top:8px" },
        h("label", {}, "Dia das fotos da galeria (opcional)"),
        inDiaGal,
        h("p", { class: "mut" }, "Vazio: o app usa a data original de cada foto. Preenchido: todas as fotos escolhidas na galeria entram neste dia (a hora original é mantida). O campo volta a ficar vazio após o envio.")),
      h("div", { class: "linha", style: "margin-top:8px" },
        h("button", { class: "bt sec pe", disabled: S.sincronizando || !S.fila.length, onclick: function () { sincronizar(true); } },
          S.sincronizando ? "Enviando..." : (S.fila.length ? "Enviar agora (" + S.fila.length + ")" : "Tudo enviado"))),
      itens.length ? blocos : h("p", { class: "mut" }, S.carregou || S.fila.length ? "Nenhuma foto nesta obra ainda." : "Aguardando carregar os dados da obra..."),
      blocoApagarVistoria());
  }
  // Fim da vistoria: só aparece para a administradora, dentro de cada obra (nada de central que apague várias de uma vez)
  function blocoApagarVistoria() {
    var obra = obraAtual();
    if (!obra || !ehAdmin()) return null;
    var regs = S.regs.filter(function (r) { return r.obra_id === obra.id; });
    if (!regs.length) return null;
    var mb = Math.round(regs.length * MB_POR_FOTO);
    if (!S.apagarTudo) return h("div", { class: "cartao", style: "margin-top:16px" },
      h("h2", {}, "Fim da vistoria"),
      h("p", { class: "mut" }, "Depois de baixar o pacote e guardar no Drive, você pode apagar as " + regs.length + " fotos desta obra para liberar espaço (cerca de " + mb + " MB)."),
      h("button", { class: "bt sec perigo", onclick: function () { S.apagarTudo = true; S.confirmouDrive = false; S.msg = ""; render(); } }, "Apagar todas as fotos desta vistoria"));
    var exp = lerExportadas(obra.id), faltam = regs.filter(function (r) { return !exp[r.id]; }).length;
    var inp = h("input", { type: "text", placeholder: "Digite APAGAR", autocapitalize: "characters", autocomplete: "off" });
    var bt = h("button", { class: "bt perigo", disabled: true, onclick: function () { if (pronto()) apagarFotosDaObra(); } }, S.apagando || "Apagar definitivamente");
    function pronto() { return inp.value.trim().toUpperCase() === "APAGAR" && (!faltam || !!S.confirmouDrive) && !S.apagando; }
    inp.oninput = function () { bt.disabled = !pronto(); };
    var chk = faltam ? h("label", { class: "chk", style: "display:block;margin:8px 0" },
      h("input", { type: "checkbox", checked: !!S.confirmouDrive, onchange: function (e) { S.confirmouDrive = e.target.checked; bt.disabled = !pronto(); } }),
      " Este aparelho não registrou o download de " + faltam + " foto(s) (pode ter sido baixado antes desta versão ou em outro aparelho). Confirmo que o pacote com todas as fotos desta obra já está salvo no Drive.") : null;
    return h("div", { class: "cartao", style: "margin-top:16px" },
      h("h2", {}, "Apagar todas as fotos desta vistoria"),
      h("p", { class: "mut" }, "Serão apagadas " + regs.length + " foto(s) de " + obra.nome_exibicao + ", não há como desfazer. O app só permite se todas já estiverem em um pacote baixado neste aparelho. Os relatórios já gerados e o cadastro da obra continuam guardados."),
      chk,
      h("div", { class: "campo" }, inp),
      h("div", { class: "linha" },
        h("button", { class: "bt sec", onclick: function () { S.apagarTudo = false; S.confirmouDrive = false; render(); } }, "Cancelar"), bt));
  }

  function telaPainel() {
    var obra = obraAtual(), itens = itensDaObra(), porDia = {};
    itens.forEach(function (it) { var d = porDia[it.dia] = porDia[it.dia] || { n: 0, e: 0, p: {} }; d.n++; if (it.entra !== false) d.e++; if (it.autor) d.p[it.autor] = 1; });
    var dias = Object.keys(porDia).sort();
    var ano = S.mes.getFullYear(), mes = S.mes.getMonth(), ini = new Date(ano, mes, 1), nDias = new Date(ano, mes + 1, 0).getDate();
    var hoje = diaDe(new Date()), celulas = [];
    ["S", "T", "Q", "Q", "S", "S", "D"].forEach(function (x) { celulas.push(h("div", { class: "cab" }, x)); });
    for (var v = 0; v < (ini.getDay() + 6) % 7; v++) celulas.push(h("div", { class: "d vz" }));
    for (var d = 1; d <= nDias; d++) {
      (function (dd) {
        var chave = ano + "-" + pad(mes + 1) + "-" + pad(dd), info = porDia[chave];
        celulas.push(h("div", { class: "d" + (info ? " tem" : "") + (chave === hoje ? " hoje" : ""), onclick: function () { S.diaSel = info ? chave : null; render(); } },
          String(dd), info ? h("small", {}, info.n + " fotos") : null));
      })(d);
    }
    var sel = S.diaSel && porDia[S.diaSel];
    var total = S.regs.length + S.fila.length, usado = total * MB_POR_FOTO, pct = Math.min(100, Math.round(usado / 1024 * 100));
    var hojeD = new Date(), de = diaDe(new Date(hojeD.getFullYear(), hojeD.getMonth(), 1)), ate = hoje;
    var iDe = h("input", { type: "date", value: de }), iAte = h("input", { type: "date", value: ate });
    return h("main", {},
      S.msg ? h("div", { class: "aviso" }, S.msg) : null,
      h("h2", {}, obra ? obra.nome_exibicao : "Obra"),
      h("div", { class: "grade" },
        h("div", { class: "cartao" }, h("div", { class: "num" }, String(dias.length)), h("div", { class: "mut" }, "dias de vistoria")),
        h("div", { class: "cartao" }, h("div", { class: "num" }, String(itens.length)), h("div", { class: "mut" }, "fotos registradas")),
        h("div", { class: "cartao" }, h("div", { class: "num" }, dias.length ? ddmm(parseDia(dias[dias.length - 1])) : "-"), h("div", { class: "mut" }, "última vistoria")),
        h("div", { class: "cartao" }, h("div", { class: "num" }, String(S.fila.length)), h("div", { class: "mut" }, "pendentes de envio (todas as obras)"))),
      h("div", { class: "cartao" },
        h("div", { class: "linha" },
          h("button", { class: "bt sec pe", onclick: function () { S.mes = new Date(ano, mes - 1, 1); render(); } }, "‹"),
          h("strong", { style: "text-align:center;text-transform:capitalize" }, MESES[mes] + " " + ano),
          h("button", { class: "bt sec pe", onclick: function () { S.mes = new Date(ano, mes + 1, 1); render(); } }, "›")),
        h("div", { class: "cal", style: "margin-top:10px" }, celulas),
        sel ? h("p", { class: "mut" }, rotuloDia(S.diaSel) + ": " + sel.n + " fotos (" + sel.e + " no relatório)" + (Object.keys(sel.p).length ? ", " + Object.keys(sel.p).length + " pessoa(s)" : "")) : h("p", { class: "mut" }, "Dias em laranja têm vistoria registrada. Toque em um dia para ver o resumo.")),
      h("div", { class: "cartao" },
        h("h2", {}, "Exportar para o relatório"),
        h("p", { class: "mut" }, "Gera um arquivo .zip com as fotos que entram no relatório, separadas por semana, e a planilha de legendas. Só inclui fotos já enviadas."),
        h("div", { class: "linha" }, h("div", { class: "campo" }, h("label", {}, "De"), iDe), h("div", { class: "campo" }, h("label", {}, "Até"), iAte)),
        h("button", { class: "bt", disabled: !!S.exportando || !S.online, onclick: function () { exportar(iDe.value, iAte.value); } }, S.exportando || "Baixar pacote (.zip)")),
      h("div", { class: "cartao" },
        h("h2", {}, "Armazenamento (plano gratuito)"),
        h("div", { style: "height:10px;border-radius:99px;background:var(--line);overflow:hidden" }, h("div", { style: "height:100%;width:" + pct + "%;background:var(--acc)" })),
        h("p", { class: "mut" }, total + " fotos, cerca de " + Math.round(usado) + " MB de 1024 MB (estimativa). Depois de gerar o relatório do mês, baixe o pacote, guarde no Drive e peça para a administradora apagar as fotos antigas.")));
  }

  // ---------------------------------------------------------------- início (dashboard geral)
  var LIMITE_DIAS = { semanal: 7, quinzenal: 15, mensal: 31 };
  function telaInicio() {
    var hoje = new Date(), hojeStr = diaDe(hoje), mesIni = diaDe(new Date(hoje.getFullYear(), hoje.getMonth(), 1));
    var ativas = S.obras.filter(function (o) { return o.ativa !== false; }), linhas = [], diasMes = {};
    ativas.forEach(function (o) {
      var regs = S.regs.filter(function (r) { return r.obra_id === o.id; }), dias = {};
      regs.forEach(function (r) { dias[r.dia] = 1; if (r.dia >= mesIni) diasMes[o.id + r.dia] = 1; });
      var ult = Object.keys(dias).sort().pop(), sem = ult ? Math.floor((parseDia(hojeStr) - parseDia(ult)) / 86400000) : null;
      var lim = LIMITE_DIAS[o.periodicidade], estado = "ok", txt = "Em dia";
      if (!ult) { estado = "fal"; txt = "Sem registros"; }
      else if (lim && sem > lim) { estado = "fal"; txt = "Atrasada"; }
      else if (lim && sem > lim * 0.8) { estado = "pen"; txt = "Atenção"; }
      else if (!lim) { estado = "pen"; txt = "Sem periodicidade"; }
      var cli = S.clientes.find(function (c) { return c.id === o.cliente_id; });
      linhas.push({ o: o, cli: cli ? cli.razao_social : (o.cliente || "-"), ult: ult, sem: sem, fotos: regs.length, estado: estado, txt: txt });
    });
    linhas.sort(function (a, b) { var p = { fal: 0, pen: 1, ok: 2 }; return p[a.estado] - p[b.estado] || (b.sem || 0) - (a.sem || 0); });
    var emDia = linhas.filter(function (l) { return l.estado === "ok"; }).length, atras = linhas.filter(function (l) { return l.estado === "fal"; }).length;
    var cards = [];
    if (temModulo("vistoria")) {
      cards.push(
        h("div", { class: "grade g4" },
          h("div", { class: "cartao" }, h("div", { class: "num" }, String(ativas.length)), h("div", { class: "mut" }, "obras ativas")),
          h("div", { class: "cartao" }, h("div", { class: "num" }, String(Object.keys(diasMes).length)), h("div", { class: "mut" }, "vistorias no mês (obra x dia)")),
          h("div", { class: "cartao" }, h("div", { class: "num", style: atras ? "color:var(--err)" : "" }, String(atras)), h("div", { class: "mut" }, "obras atrasadas ou sem registro")),
          h("div", { class: "cartao" }, h("div", { class: "num" }, String(S.fila.length)), h("div", { class: "mut" }, "fotos pendentes de envio"))),
        h("div", { class: "cartao" },
          h("h2", {}, "Situação das obras"),
          linhas.length ? h("div", { class: "tabela" },
            h("div", { class: "tr th" }, h("span", {}, "Obra"), h("span", {}, "Última vistoria"), h("span", {}, "Fotos"), h("span", {}, "Situação")),
            linhas.map(function (l) {
              return h("div", { class: "tr", onclick: function () { S.obraId = l.o.id; guardado("obra", l.o.id); irPara("painel"); } },
                h("span", {}, h("strong", {}, l.o.nome_exibicao), h("br"), h("small", { class: "mut" }, l.cli + (l.o.periodicidade ? " | " + l.o.periodicidade : ""))),
                h("span", {}, l.ult ? ddmm(parseDia(l.ult)) + " (" + l.sem + " d)" : "-"),
                h("span", {}, String(l.fotos)),
                h("span", {}, h("span", { class: "tag " + (l.estado === "ok" ? "env" : l.estado === "pen" ? "pen" : "fal") }, l.txt)));
            })) : h("p", { class: "mut" }, "Nenhuma obra ativa. Cadastre em Vistoria, Clientes e obras."),
          h("p", { class: "mut" }, "O alerta usa a periodicidade cadastrada em cada obra (semanal, quinzenal ou mensal). Obras sem periodicidade ficam em atenção."),
          emDia ? null : null));
    }
    var breves = [];
    MENU.forEach(function (s) {
      if (s.sec === "MANUAL" || s.sec === "LAUDO") if (temModulo(s.mod)) breves.push(h("div", { class: "cartao" }, h("h2", {}, s.sec), h("p", { class: "mut" }, s.itens.map(function (i) { return i.rot; }).join(", ")), h("span", { class: "tag pen" }, "em desenvolvimento")));
    });
    return h("main", {}, S.msg ? h("div", { class: "aviso" }, S.msg) : null, cards, breves.length ? h("div", { class: "grade g3" }, breves) : null);
  }
  function telaEmBreve(id) {
    return h("main", {}, h("div", { class: "cartao" }, h("h2", {}, tituloDe(id)),
      h("p", {}, "Módulo em definição. Ele será desenvolvido depois que a metodologia e o modelo de documento forem fornecidos pela engenharia."),
      h("p", { class: "mut" }, "A estrutura de acesso, o login e o banco de dados já estão prontos e serão reaproveitados.")));
  }

  // ---------------------------------------------------------------- relatórios (tipo, IA, aprovação)
  var PRECOS = { "claude-haiku-4-5-20251001": [1, 5], "claude-sonnet-5-5": [2, 10] };   // US$ por milhão de tokens (entrada, saída)
  function modeloDe(id) { return S.modelos.find(function (m) { return m.id === id; }) || null; }
  function fimDaSemana(seg) {
    var ds = itensDaObra().filter(function (i) { return !i._pend && i.semana === seg; }).map(function (i) { return i.dia; }).sort();
    return ds.length ? parseDia(ds[ds.length - 1]) : sexta(seg);   // o período termina no último dia de visita, não na sexta-feira
  }
  function rotuloPeriodoSemana(seg) { var f = fimDaSemana(seg); return ddmm(parseDia(seg)) + " a " + ddmm(f) + "/" + f.getFullYear(); }
  function dataBR(dia) { var d = parseDia(dia); return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear(); }
  function novoRel() {
    var itens = itensDaObra().filter(function (i) { return !i._pend; }), ult = itens.length ? itens[itens.length - 1] : null;
    var seg = ult ? ult.semana : diaDe(segundaDe(diaDe(new Date())));
    var ob = obraAtual(), tp = tipoDe(ob), padrao = (tp === "obra" && modeloDe("obra-e5")) ? "obra-e5" : (tp === "consultoria" && modeloDe("consultoria")) ? "consultoria" : (modeloDe("fiscalizacao") ? "fiscalizacao" : (S.modelos[0] ? S.modelos[0].id : null));
    return { id: null, modelo_id: padrao, outros: false,
      de: seg, ate: diaDe(fimDaSemana(seg)), tema: "", descricao: "", usar_item4: false, status: "rascunho",
      conteudo: { resumos: {}, secoes: [], pendencias: [] }, uso_ia: {}, ocupado: "", prop: null, aviso: "" };
  }
  function abrirRel(r) {
    S.rel = { id: r.id, modelo_id: r.modelo_id, outros: false, de: r.periodo_ini, ate: r.periodo_fim, tema: r.tema || "", descricao: r.descricao || "",
      usar_item4: !!r.usar_item4, status: r.status, conteudo: JSON.parse(JSON.stringify(r.conteudo || {})), uso_ia: r.uso_ia || {}, ocupado: "", prop: null, aviso: "" };
    S.rel.conteudo.resumos = S.rel.conteudo.resumos || {}; S.rel.conteudo.secoes = S.rel.conteudo.secoes || []; S.rel.conteudo.pendencias = S.rel.conteudo.pendencias || [];
    render();
  }
  // páginas do relatório fotográfico: mesma regra do pacote (por semana, ordem da hora, 4 fotos por página)
  // Foto sem legenda = repete o ponto da foto anterior do mesmo dia (herda legenda, sistema e local)
  function itensDoPeriodo(de, ate) {
    var lista = itensDaObra().filter(function (i) { return !i._pend && i.entra !== false && i.dia >= de && i.dia <= ate; })
      .sort(function (a, b) { return new Date(a.ts) - new Date(b.ts); });
    var ult = null, diaUlt = "", ultLocal = "";
    return lista.map(function (i) {
      if (i.dia !== diaUlt) { ult = null; diaUlt = i.dia; ultLocal = ""; }
      var e = Object.assign({}, i, { herdada: false });
      if (!(i.legenda || "").trim() && ult) {
        e.legenda = ult.legenda; e.herdada = true;
        if (!e.sistema) e.sistema = ult.sistema;
        if (!e.local) e.local = ult.local;
      }
      if (!(e.local || "").trim() && ultLocal) e.local = ultLocal;   // pavimento em branco puxa o da foto anterior do dia, mesmo com legenda própria
      if ((e.local || "").trim()) ultLocal = e.local;
      if ((e.legenda || "").trim() && !e.herdada) ult = { legenda: e.legenda, sistema: e.sistema || "", local: e.local || "" };
      return e;
    });
  }
  function paginasDoPeriodo(de, ate) {
    var itens = itensDoPeriodo(de, ate), sem = {}, pags = [];
    itens.forEach(function (i) { (sem[i.semana] = sem[i.semana] || []).push(i); });
    Object.keys(sem).sort().forEach(function (seg) {
      for (var k = 0; k < sem[seg].length; k += 4) pags.push({ chave: seg + "|" + (k / 4 + 1), semana: seg, n: k / 4 + 1, fotos: sem[seg].slice(k, k + 4) });
    });
    return pags;
  }
  // "1º pavimento", "1° Pavimento " e "1o pavimento" são o mesmo local
  function chaveLocal(v) {
    return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
      .replace(/[º°ª]/g, "o").replace(/\s+/g, " ").trim();
  }
  function gruposDoPeriodo(modelo, de, ate) {
    var itens = itensDoPeriodo(de, ate).filter(function (i) {
      return !i.herdada || (i.diagnostico || "").trim() || (i.orientacao || "").trim();   // fotos que repetem a legenda não duplicam texto
    }), mapa = {}, ordem = [];
    var modo = modelo.agrupar_por || "periodo", tpl = modelo.rotulo_subitem || "{periodo}";
    itens.forEach(function (i) {
      var chave = modo === "dia" ? i.dia : modo === "sistema" ? (i.sistema || "") : modo === "local" ? chaveLocal(i.local) : i.semana;
      if (!mapa[chave]) {
        var t = tpl.replace("{periodo}", modo === "periodo" ? rotuloPeriodoSemana(i.semana) : "")
          .replace("{data}", dataBR(i.dia)).replace("{sistema}", i.sistema || "Sem sistema ou ambiente indicado").replace("{local}", (i.local || "").trim() || "Sem pavimento indicado");
        mapa[chave] = { chave: modo + ":" + chave, titulo: t, itens: [] }; ordem.push(chave);
      }
      mapa[chave].itens.push({ dia: i.dia, sistema: i.sistema || "", local: i.local || "", legenda: i.herdada ? "" : (i.legenda || ""), diagnostico: i.diagnostico || "", orientacao: i.orientacao || "" });
    });
    if (modo !== "sistema" && modo !== "local") ordem.sort();
    return ordem.map(function (c) { return mapa[c]; });
  }

  // ---------- relatório de obra (E5): registros por visita e por ambiente, e geração do Word no navegador
  var ORD = ["", "Primeiro", "Segundo", "Terceiro", "Quarto", "Quinto", "Sexto", "Sétimo", "Oitavo", "Nono", "Décimo"];
  function rankLocal(k) {
    if (/fachada/.test(k)) return 0; if (/terreo/.test(k)) return 1;
    var m = k.match(/^(\d+)o? ?pav/); if (m) return 1 + (+m[1]);
    if (/cobertura/.test(k)) return 90; return k ? 50 : 99;
  }
  function tituloLocal(local) {
    var k = chaveLocal(local), m = k.match(/^(\d+)o? ?pav/);
    if (/fachada/.test(k)) return "Fachada"; if (/terreo/.test(k)) return "Térreo"; if (/cobertura/.test(k)) return "Cobertura";
    if (m && ORD[+m[1]]) return ORD[+m[1]] + " Pavimento";
    var t = (local || "").trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : "Sem pavimento indicado";
  }
  function nomeMes(d, cap) { var m = MESES[parseDia(d).getMonth()]; return cap ? m.charAt(0).toUpperCase() + m.slice(1) : m; }
  function rotuloVisita(d1, d2, cap) {   // "Registro do Dia 9 de Setembro", "... 9 a 10 de Setembro", "... 31 de Julho a 2 de Agosto"
    var a = parseDia(d1), b = parseDia(d2), ini = cap ? "Registro do Dia " : "Registro do dia ", fim = cap ? "" : " de " + a.getFullYear();
    if (d1 === d2) return ini + a.getDate() + " de " + nomeMes(d1, cap) + fim;
    if (a.getMonth() === b.getMonth()) return ini + a.getDate() + " a " + b.getDate() + " de " + nomeMes(d1, cap) + fim;
    return ini + a.getDate() + " de " + nomeMes(d1, cap) + " a " + b.getDate() + " de " + nomeMes(d2, cap) + fim;
  }
  // visitas do período (uma por semana com fotos), cada uma com seus ambientes na ordem da obra
  function visitasObra(de, ate) {
    var itens = itensDoPeriodo(de, ate), sem = {};
    itens.forEach(function (i) { (sem[i.semana] = sem[i.semana] || []).push(i); });
    return Object.keys(sem).sort().map(function (seg) {
      var dias = sem[seg].map(function (i) { return i.dia; }).sort(), locais = {}, ordem = [];
      sem[seg].forEach(function (i) {
        var k = chaveLocal(i.local);
        if (!locais[k]) { locais[k] = { chave: "obra:" + seg + "|" + k, local: i.local || "", titulo: tituloLocal(i.local), rank: rankLocal(k), fotos: [], itens: [] }; ordem.push(k); }
        if (i.foto_path) locais[k].fotos.push(i);
        if (!i.herdada || (i.diagnostico || "").trim() || (i.orientacao || "").trim())
          locais[k].itens.push({ dia: i.dia, sistema: i.sistema || "", local: i.local || "", legenda: i.herdada ? "" : (i.legenda || ""), diagnostico: i.diagnostico || "", orientacao: i.orientacao || "" });
      });
      var grupos = ordem.map(function (k) { return locais[k]; }).sort(function (a, b) { return a.rank - b.rank; });
      return { semana: seg, dia_ini: dias[0], dia_fim: dias[dias.length - 1], toc: rotuloVisita(dias[0], dias[dias.length - 1], true),
        subtitulo: rotuloVisita(dias[0], dias[dias.length - 1], false), grupos: grupos };
    });
  }
  function gruposObraTexto(de, ate) {   // um grupo de texto por visita e ambiente
    var lista = [];
    visitasObra(de, ate).forEach(function (v) {
      v.grupos.forEach(function (g) { lista.push({ chave: g.chave, titulo: g.titulo, visita: v.toc, itens: g.itens }); });
    });
    return lista;
  }
  function carregarScript(src) {
    return new Promise(function (ok, erro) {
      if (document.querySelector('script[data-l="' + src + '"]')) return ok();
      var sc = document.createElement("script"); sc.src = src; sc.dataset.l = src; sc.onload = ok;
      sc.onerror = function () { erro(new Error("Não foi possível carregar " + src + ". Confira se os arquivos novos foram enviados ao GitHub.")); };
      document.head.appendChild(sc);
    });
  }
  async function gerarWordE5() {
    var R = S.rel, obra = obraAtual(), f = obra.ficha || {};
    if (!S.online) { R.aviso = "Gerar o Word precisa de internet."; render(); return; }
    var ch = R.conteudo.chuva;
    if (!ch || !ch.dias || !Object.keys(ch.dias).length) { R.aviso = "Falta a chuva do mês. Toque em \"Buscar chuva do mês\" antes de gerar o Word."; render(); return; }
    var visitas = visitasObra(R.de, R.ate);
    if (!visitas.length) { R.aviso = "Não há fotos no período."; render(); return; }
    var pend = 0, semTexto = 0;
    visitas.forEach(function (v) {
      v.grupos.forEach(function (g) {
        var s = R.conteudo.secoes.find(function (x) { return x.chave === g.chave; });
        if (!s || !(s.texto || "").trim()) semTexto++; else pend += pendentes(s.texto);
      });
    });
    if (semTexto) { R.aviso = semTexto + " ambiente(s) sem texto. Toque em \"Gerar rascunho de novo (IA)\" para redigir e revise antes de gerar o Word."; render(); return; }
    if (pend) { R.aviso = "Ainda há " + pend + " trecho(s) \"[A CONFIRMAR]\" nos textos. Corrija, salve e gere de novo."; render(); return; }
    try {
      S.exportando = "Preparando..."; render();
      await carregarScript("vendor/docx.js"); await carregarScript("e5docx.js");
      var caminhos = [], idx = {};
      visitas.forEach(function (v) { v.grupos.forEach(function (g) { g.fotos.forEach(function (i) { if (idx[i.foto_path] === undefined) { idx[i.foto_path] = caminhos.length; caminhos.push(i.foto_path); } }); }); });
      var figsCam = [f.fig1_path, f.fig2_path].filter(Boolean), todos = caminhos.concat(figsCam), urls = [];
      for (var k = 0; k < todos.length; k += 100) {
        var su = await S.sb.storage.from("fotos").createSignedUrls(todos.slice(k, k + 100), 3600);
        if (su.error) throw new Error(msgErro(su.error));
        su.data.forEach(function (x) { urls.push(x.signedUrl); });
      }
      var cfg = {
        obra: { nome_exibicao: obra.nome_exibicao, cidade_assinatura: obra.cidade_assinatura, ficha: f },
        mesRotulo: nomeMes(R.de, true) + " de " + parseDia(R.de).getFullYear(),
        dataAssinatura: (function () { var d = parseDia(visitas[visitas.length - 1].dia_fim); return d.getDate() + " de " + MESES[d.getMonth()] + " de " + d.getFullYear(); })(),
        chuva: ch, figs: urls.slice(caminhos.length), base: "assets/e5/",
        blocos: visitas.map(function (v) {
          return { toc: v.toc, subtitulo: v.subtitulo, grupos: v.grupos.map(function (g) {
            var s = R.conteudo.secoes.find(function (x) { return x.chave === g.chave; });
            return { titulo: (s.titulo || g.titulo), texto: s.texto, fotos: g.fotos.map(function (i) { return urls[idx[i.foto_path]]; }) };
          }) };
        })
      };
      var ultimo = 0;
      var blob = await window.E5Docx.gerar(cfg, function (m) { var agora = Date.now(); if (agora - ultimo > 700) { ultimo = agora; S.exportando = m; render(); } });
      baixar(blob, "Relatorio_Obra_" + slug(obra.nome_no_texto || obra.nome_exibicao).replace(/-/g, "_") + "_" + nomeMes(R.de, false).toUpperCase() + "_" + parseDia(R.de).getFullYear() + ".docx");
      S.exportando = "";
      R.aviso = "Word gerado e baixado. Ao abrir no Word, responda Sim para atualizar os campos (números do sumário). Instale a fonte Montserrat no computador, se ainda não estiver.";
      render();
    } catch (e) { S.exportando = ""; R.aviso = "Não foi possível gerar o Word: " + msgErro(e); render(); }
  }
  async function chamarIA(tarefa, dados) {
    var r = await S.sb.functions.invoke("gerar-texto", { body: Object.assign({ tarefa: tarefa }, dados) });
    if (r.error) {
      var m = msgErro(r.error);
      try { if (r.error.context && r.error.context.json) { var j = await r.error.context.json(); if (j && j.erro) m = j.erro; } } catch (e) { /* mantém */ }
      if (/not found|404/i.test(m)) m = "A função da IA ainda não foi publicada no Supabase (passo de instalação da IA).";
      throw new Error(m);
    }
    if (!r.data || r.data.ok === false) throw new Error((r.data && r.data.erro) || "A IA não respondeu.");
    return r.data;
  }
  function somarUso(R, uso) {
    if (!uso) return;
    var u = R.uso_ia[uso.modelo] = R.uso_ia[uso.modelo] || { entrada: 0, saida: 0, chamadas: 0 };
    u.entrada += uso.entrada || 0; u.saida += uso.saida || 0; u.chamadas++;
  }
  function custoUS(uso_ia) {
    var t = 0;
    Object.keys(uso_ia || {}).forEach(function (m) { var p = PRECOS[m]; if (p) t += (uso_ia[m].entrada * p[0] + uso_ia[m].saida * p[1]) / 1e6; });
    return t;
  }
  function pendentes(txt) { return ((txt || "").match(/\[A CONFIRMAR\]/g) || []).length; }
  var LIMITE_CHUVA_MM = 1;
  async function buscarChuva() {
    var R = S.rel, obra = obraAtual(), f = (obra && obra.ficha) || {};
    var lat = parseFloat(String(f.lat || "").replace(",", ".")), lon = parseFloat(String(f.lon || "").replace(",", "."));
    if (isNaN(lat) || isNaN(lon)) { R.aviso = "Informe latitude e longitude da obra em Clientes e obras para buscar a chuva."; render(); return; }
    var p = (R.de || R.ate).split("-"), ano = +p[0], mes = +p[1], ultimo = new Date(ano, mes, 0).getDate();   // mês da primeira visita (a última visita pode cair no mês seguinte)
    var ini = ano + "-" + pad(mes) + "-01", fim = ano + "-" + pad(mes) + "-" + pad(ultimo), ontem = diaDe(new Date(Date.now() - 86400000));
    if (fim > ontem) fim = ontem;
    if (fim < ini) { R.aviso = "O mês do relatório ainda não tem dias fechados."; render(); return; }
    try {
      R.ocupado = "Buscando a chuva do mês..."; render();
      var q = "latitude=" + lat + "&longitude=" + lon + "&daily=precipitation_sum&timezone=America%2FSao_Paulo";
      var mm = {};
      var r1 = await fetch("https://archive-api.open-meteo.com/v1/archive?" + q + "&start_date=" + ini + "&end_date=" + fim);
      if (r1.ok) { var j1 = await r1.json(); (j1.daily.time || []).forEach(function (d, i) { if (j1.daily.precipitation_sum[i] != null) mm[d] = j1.daily.precipitation_sum[i]; }); }
      var faltam = false, d0 = parseDia(ini);
      for (var d = d0; diaDe(d) <= fim; d.setDate(d.getDate() + 1)) if (mm[diaDe(d)] === undefined) faltam = true;
      if (faltam) {
        var r2 = await fetch("https://api.open-meteo.com/v1/forecast?" + q + "&past_days=60&forecast_days=1");
        if (r2.ok) { var j2 = await r2.json(); (j2.daily.time || []).forEach(function (d, i) { if (mm[d] === undefined && d >= ini && d <= fim && j2.daily.precipitation_sum[i] != null) mm[d] = j2.daily.precipitation_sum[i]; }); }
      }
      var dias = {};
      Object.keys(mm).sort().forEach(function (d) { dias[d] = mm[d] >= LIMITE_CHUVA_MM; });
      if (!Object.keys(dias).length) throw new Error("a fonte não devolveu dados");
      R.conteudo.chuva = { mes: ano + "-" + pad(mes), dias: dias, mm: mm, fonte: "Open-Meteo", limite_mm: LIMITE_CHUVA_MM };
      R.ocupado = ""; R.aviso = "Chuva do mês carregada. Confira os dias e toque num dia para corrigir (azul = com chuva)."; render();
    } catch (e) { R.ocupado = ""; R.aviso = "Não foi possível buscar a chuva: " + msgErro(e); render(); }
  }
  function cartaoChuva(R) {
    var ch = R.conteudo.chuva, partes = [h("h2", {}, "Item 2: registros do mês relacionados ao tempo"),
      h("button", { class: "bt sec", disabled: !!R.ocupado || !S.online, onclick: buscarChuva }, R.ocupado || (ch ? "Buscar a chuva de novo" : "Buscar chuva do mês"))];
    if (ch && ch.dias) {
      var ks = Object.keys(ch.dias).sort(), com = ks.filter(function (k) { return ch.dias[k]; }).length;
      partes.push(h("p", { class: "mut" }, "Mês " + ch.mes + ": " + (ks.length - com) + " dia(s) sem chuva e " + com + " com chuva. Toque no dia para trocar."));
      partes.push(h("div", { class: "faixa" }, ks.map(function (k) {
        var mmd = ch.mm && ch.mm[k] != null ? " (" + ch.mm[k].toFixed(1) + " mm)" : "";
        return h("button", { class: "bt pe" + (ch.dias[k] ? "" : " sec"), style: "flex:0 0 auto;min-width:44px;margin:2px", title: k + mmd,
          onclick: function () { ch.dias[k] = !ch.dias[k]; render(); } }, String(+k.slice(8)));
      })));
    }
    return h("div", { class: "cartao" }, partes);
  }
  function ehObraModelo(id) { var m = modeloDe(id); return !!(m && m.layout === "obra"); }
  function dadosRel(R) {
    return { obra_id: S.obraId, modelo_id: R.modelo_id, periodo_ini: R.de, periodo_fim: R.ate, tema: R.tema, descricao: R.descricao,
      usar_item4: !!R.usar_item4 && R.modelo_id !== "fiscalizacao" && !ehObraModelo(R.modelo_id), conteudo: R.conteudo, uso_ia: R.uso_ia };
  }
  async function salvarRel(aprovar) {
    var R = S.rel;
    if (!R.modelo_id) { R.aviso = "Escolha o tipo de vistoria."; render(); return; }
    if (!S.online) { R.aviso = "Salvar o relatório precisa de internet."; render(); return; }
    var linha = dadosRel(R); linha.status = aprovar ? "aprovado" : "rascunho";
    var r = R.id ? await S.sb.from("relatorios").update(linha).eq("id", R.id).select().single()
                 : await S.sb.from("relatorios").insert(linha).select().single();
    if (r.error) { R.aviso = colunaAusente(r.error) || /relation|does not exist/i.test(r.error.message || "") ? "Falta rodar o script 04 no Supabase." : "Erro ao salvar: " + msgErro(r.error); render(); return; }
    R.id = r.data.id; R.status = r.data.status;
    S.relatorios = [r.data].concat(S.relatorios.filter(function (x) { return x.id !== r.data.id; }));
    await dbPut("cache", { k: "relatorios", v: S.relatorios });
    R.aviso = aprovar ? "Relatório aprovado e salvo." : "Rascunho salvo."; render();
  }
  // se a IA não devolver as orientações, usa o que foi ditado em cada foto (sem reescrita), para nada se perder
  function orientacoesDoGrupo(s, g, avisos) {
    var ia = s && s.orientacoes ? s.orientacoes.trim() : "";
    if (ia && ia !== "[A CONFIRMAR]") return ia;
    var vistos = {}, lista = [];
    g.itens.forEach(function (i) { var t = (i.orientacao || "").trim(); if (t && !vistos[t]) { vistos[t] = 1; lista.push(t); } });
    if (!lista.length) return "[A CONFIRMAR]";
    avisos.push("Item 4 de \"" + g.titulo + "\": a IA não devolveu as orientações, então entraram como ditadas, sem revisão. Revise o texto.");
    return lista.map(function (t, k) { return (k + 1) + ". " + t; }).join("\n");
  }
  async function gerarRascunho() {
    var R = S.rel, modelo = modeloDe(R.modelo_id), obra = obraAtual();
    if (!modelo) { R.aviso = "Escolha ou crie o tipo de vistoria antes."; render(); return; }
    var pags = paginasDoPeriodo(R.de, R.ate), grupos = modelo.layout === "obra" ? gruposObraTexto(R.de, R.ate) : gruposDoPeriodo(modelo, R.de, R.ate);
    if (!pags.length) { R.aviso = "Não há fotos enviadas, marcadas para o relatório, nesse período."; render(); return; }
    try {
      var resumos = {}, base = pags.map(function (p) {
        return { chave: p.chave, fotos: p.fotos.map(function (f, k) { return { n: k + 1, sistema: f.sistema || "", local: f.local || "", legenda: f.legenda || "", repete: !!f.herdada }; }) };
      });
      for (var k = 0; k < base.length && modelo.layout !== "obra"; k += 10) {
        R.ocupado = "Resumindo as legendas das páginas (" + Math.min(k + 10, base.length) + " de " + base.length + ")..."; render();
        var a = await chamarIA("resumos", { paginas: base.slice(k, k + 10) });
        a.resultado.resumos.forEach(function (x) { resumos[x.chave] = x.resumo; });
        somarUso(R, a.uso);
      }
      if (modelo.layout === "obra") {   // relatório de obra: busca a chuva do mês sozinha, se ainda não estiver carregada
        var mesRef = (R.de || R.ate).slice(0, 7);
        if (!R.conteudo.chuva || R.conteudo.chuva.mes !== mesRef) { await buscarChuva(); R.ocupado = ""; }
      }
      var cli = obra.cliente || "";
      var res = { secoes: [], pendencias: [] };
      for (var gi = 0; gi < grupos.length; gi++) {
        R.ocupado = "Redigindo o item 3 (" + (gi + 1) + " de " + grupos.length + ")..."; render();
        var b = await chamarIA("item3", {
          modelo: { id: modelo.id, nome: modelo.nome, rotulo_item3: modelo.rotulo_item3, rotulo_item4: modelo.rotulo_item4, instrucoes_ia: modelo.instrucoes_ia },
          relatorio: { cliente: cli, objetivo: obra.objetivo || "", nome_obra: obra.nome_no_texto || obra.nome_exibicao, tema: R.tema, descricao: R.descricao,
            periodo: dataBR(R.de) + " a " + dataBR(R.ate), usar_item4: R.usar_item4 && modelo.id !== "fiscalizacao" && modelo.layout !== "obra" },
          grupos: [grupos[gi]]
        });
        somarUso(R, b.uso);
        res.secoes = res.secoes.concat(b.resultado.secoes || []);
        res.pendencias = res.pendencias.concat(b.resultado.pendencias || []);
      }
      var avisos = [];
      var funcaoAntiga = res.secoes.length > 0 && res.secoes.every(function (x) { return x.orientacoes === undefined; });
      if (funcaoAntiga) avisos.push("A função da IA publicada no Supabase está na versão anterior. Publique a versão nova do arquivo funcao_gerar-texto.ts e gere de novo.");
      R.conteudo = {
        chuva: R.conteudo.chuva,
        resumos: resumos,
        secoes: grupos.map(function (g) {
          var s = res.secoes.find(function (x) { return x.chave === g.chave; });
          return { chave: g.chave, titulo: g.titulo, visita: g.visita || "", texto: s && s.texto ? s.texto : "[A CONFIRMAR]",
            orientacoes: (R.usar_item4 && modelo.id !== "fiscalizacao" && modelo.layout !== "obra") ? orientacoesDoGrupo(s, g, avisos) : "" };
        }),
        pendencias: (res.pendencias || []).concat(avisos)
      };
      R.ocupado = ""; R.aviso = "Rascunho gerado. Revise cada texto antes de aprovar.";
      await salvarRel(false);
    } catch (e) { R.ocupado = ""; R.aviso = "Não foi possível gerar: " + msgErro(e); render(); }
  }
  async function proporModelo() {
    var R = S.rel, obra = obraAtual();
    if (!(R.descricao || "").trim()) { R.aviso = "Descreva brevemente do que se trata a vistoria."; render(); return; }
    try {
      R.ocupado = "Propondo título e estrutura..."; render();
      var a = await chamarIA("modelo_outros", { descricao: R.descricao, nome_obra: obra.nome_no_texto || obra.nome_exibicao, cliente: obra.cliente || "" });
      somarUso(R, a.uso); R.prop = a.resultado; R.ocupado = ""; R.aviso = "Proposta pronta. Ajuste o que quiser e salve como modelo."; render();
    } catch (e) { R.ocupado = ""; R.aviso = "Não foi possível propor: " + msgErro(e); render(); }
  }
  async function salvarModelo() {
    var R = S.rel, p = R.prop;
    if (!p || !(p.nome || "").trim() || !(p.titulo_capa || "").trim()) { R.aviso = "Preencha ao menos o nome e o título da capa."; render(); return; }
    var id = slug(p.nome) + "-" + Math.random().toString(36).slice(2, 6);
    var linha = { id: id, nome: p.nome.trim(), titulo_capa: p.titulo_capa.trim(), inclui_periodo: false, rotulo_item3: p.rotulo_item3 || "Considerações Finais",
      agrupar_por: p.agrupar_por || "periodo", rotulo_subitem: p.rotulo_subitem || "{periodo}", tem_item4: !!p.tem_item4, rotulo_item4: "Proposta de correção",
      tipo_encerramento: p.tipo_encerramento || "relatório de vistoria técnica", instrucoes_ia: p.instrucoes_ia || "", sistema: false };
    var r = await S.sb.from("modelos_relatorio").insert(linha).select().single();
    if (r.error) { R.aviso = "Erro ao salvar o modelo: " + msgErro(r.error); render(); return; }
    S.modelos.push(r.data); await dbPut("cache", { k: "modelos", v: S.modelos });
    R.modelo_id = id; R.outros = false; if (p.tema && !R.tema) R.tema = p.tema; R.usar_item4 = !!p.tem_item4; R.prop = null;
    R.aviso = "Modelo salvo e selecionado. Ele ficará disponível nos próximos relatórios."; render();
  }
  function ligado(rotulo, obj, chave, o) {
    o = o || {};
    var el;
    if (o.tipo === "area") el = h("textarea", { rows: o.linhas || 3, value: obj[chave] || "" });
    else if (o.tipo === "select") { el = h("select", {}, o.opcoes.map(function (x) { return h("option", { value: x[0] }, x[1]); })); el.value = obj[chave] || o.opcoes[0][0]; }
    else if (o.tipo === "check") { el = h("input", { type: "checkbox", checked: !!obj[chave] }); el.addEventListener("change", function (e) { obj[chave] = e.target.checked; render(); }); return h("label", { class: "chk", style: "margin:8px 0" }, el, rotulo); }
    else el = h("input", { type: o.tipo || "text", value: obj[chave] || "" });
    el.addEventListener(o.tipo === "select" ? "change" : "input", function (e) { obj[chave] = e.target.value; if (o.aoMudar) o.aoMudar(); });
    return h("div", { class: "campo" }, h("label", {}, rotulo), el);
  }
  function nomeCliente(o) { var c = S.clientes.find(function (x) { return x.id === o.cliente_id; }); return (c && c.razao_social) || o.cliente || "Sem cliente"; }
  function cartaoObraRel() {   // escolha explícita: tipo, cliente e obra, antes de criar ou abrir relatórios
    var cur = obraAtual(), tipoAt = tipoDe(cur), ativas = S.obras.filter(function (o) { return o.ativa !== false || o.id === S.obraId; });
    var doTipo = ativas.filter(function (o) { return tipoDe(o) === tipoAt; });
    var clientes = []; doTipo.forEach(function (o) { var n = nomeCliente(o); if (clientes.indexOf(n) < 0) clientes.push(n); });
    clientes.sort(function (a, b) { return a.localeCompare(b); });
    var cliAt = cur ? nomeCliente(cur) : "", obrasCli = doTipo.filter(function (o) { return nomeCliente(o) === cliAt; });
    function escolher(o) { S.obraId = o ? o.id : null; guardado("obra", S.obraId || ""); S.rel = null; render(); }
    function sel(rot, valor, opcoes, aoMudar) {
      var el = h("select", { onchange: function (e) { aoMudar(e.target.value); } }, opcoes.map(function (op) { return h("option", { value: op[0] }, op[1]); }));
      el.value = valor; return h("div", { class: "campo" }, h("label", {}, rot), el);
    }
    return h("div", { class: "cartao" }, h("h2", {}, "Para qual obra é o relatório?"),
      sel("Tipo de vistoria", tipoAt, TIPOS.map(function (t) { return [t.id, t.rot]; }), function (t) {
        escolher(ativas.find(function (o) { return tipoDe(o) === t; }) || null);
        if (!S.obraId) { S.msg = "Nenhuma obra ativa neste tipo."; render(); }
      }),
      sel("Cliente", cliAt, clientes.map(function (n) { return [n, n]; }), function (n) { escolher(doTipo.find(function (o) { return nomeCliente(o) === n; })); }),
      sel("Obra", S.obraId || "", obrasCli.map(function (o) { return [o.id, o.nome_exibicao]; }), function (id) { escolher(S.obras.find(function (o) { return o.id === id; })); }));
  }
  function telaRelatorios() {
    var obra = obraAtual(), R = S.rel;
    if (!obra) return h("main", {}, h("p", { class: "mut" }, "Cadastre uma obra em Clientes e obras."));
    if (S.semScript04 && !S.modelos.length) {
      return h("main", {}, h("div", { class: "cartao" }, h("h2", {}, "Falta um passo no Supabase"),
        h("p", {}, "Para usar tipos de relatório e a IA, rode o script 04_modelos_relatorio_ia.sql no SQL Editor do Supabase e depois atualize o app.")));
    }
    if (!R) {
      var lista = S.relatorios.filter(function (r) { return r.obra_id === S.obraId; });
      return h("main", {},
        S.msg ? h("div", { class: "aviso" }, S.msg) : null,
        cartaoObraRel(),
        h("button", { class: "bt", onclick: function () { S.rel = novoRel(); render(); } }, "Novo relatório para " + obra.nome_exibicao),
        lista.length ? lista.map(function (r) {
          var m = modeloDe(r.modelo_id), chave = "dr" + r.id;
          return h("div", { class: "cartao" },
            h("div", { class: "meta" }, h("strong", {}, m ? m.nome : r.modelo_id), h("span", { class: "tag " + (r.status === "aprovado" ? "env" : "pen") }, r.status === "aprovado" ? "Aprovado" : "Rascunho")),
            h("p", { class: "mut" }, dataBR(r.periodo_ini) + " a " + dataBR(r.periodo_fim) + (r.tema ? " · " + r.tema : "")),
            h("div", { class: "linha" },
              h("button", { class: "bt sec pe", onclick: function () { abrirRel(r); } }, "Abrir"),
              ehAdmin() ? h("button", { class: "bt sec pe perigo", onclick: function () { confirmar(chave, async function () {
                var d = await S.sb.from("relatorios").delete().eq("id", r.id);
                if (!d.error) { S.relatorios = S.relatorios.filter(function (x) { return x.id !== r.id; }); await dbPut("cache", { k: "relatorios", v: S.relatorios }); }
                render(); }); } }, S.confirmar === chave ? "Confirmar?" : "Excluir") : null));
        }) : h("p", { class: "mut" }, "Nenhum relatório criado para esta obra ainda."));
    }
    var modelo = modeloDe(R.modelo_id), pags = paginasDoPeriodo(R.de, R.ate), semLeg = 0, repetem = 0;
    pags.forEach(function (p) { p.fotos.forEach(function (f) { if (f.herdada) repetem++; else if (!(f.legenda || "").trim()) semLeg++; }); });
    var customs = S.modelos.filter(function (m) { return !m.sistema && m.ativo !== false; });
    function botaoTipo(rot, ativo, fn) { return h("button", { class: "bt pe" + (ativo ? "" : " sec"), onclick: fn }, rot); }
    var ehOutros = R.outros || (modelo && !modelo.sistema && modelo.layout !== "obra");
    var cartaoTipo = h("div", { class: "cartao" }, h("h2", {}, "Tipo de vistoria"),
      h("div", { class: "linha" },
        tipoDe(obra) === "obra" ? null : botaoTipo("Fiscalização", !ehOutros && R.modelo_id === "fiscalizacao", function () { R.modelo_id = "fiscalizacao"; R.outros = false; render(); }),
        tipoDe(obra) === "obra" ? null : botaoTipo("Consultoria", !ehOutros && R.modelo_id === "consultoria", function () { R.modelo_id = "consultoria"; R.outros = false; render(); }),
        (tipoDe(obra) === "obra" && modeloDe("obra-e5")) ? botaoTipo("Relatório de obra (E5)", R.modelo_id === "obra-e5", function () { R.modelo_id = "obra-e5"; R.outros = false; R.usar_item4 = false; render(); }) : null,
        tipoDe(obra) === "obra" ? null : botaoTipo("Outros tipos", ehOutros && R.modelo_id !== "obra-e5", function () { R.outros = true; R.modelo_id = null; render(); })));
    if (ehOutros) {
      cartaoTipo.append(
        customs.length ? h("div", { class: "campo" }, h("label", {}, "Modelos de outros tipos já salvos"),
          (function () {
            var s = h("select", { onchange: function (e) { R.modelo_id = e.target.value || null; R.outros = !e.target.value; render(); } },
              [h("option", { value: "" }, "Criar um novo tipo")].concat(customs.map(function (m) { return h("option", { value: m.id }, m.nome); })));
            s.value = (modelo && !modelo.sistema) ? modelo.id : ""; return s; })()) : null);
      if (!modelo) {
        cartaoTipo.append(ligado("Descreva brevemente do que se trata a vistoria", R, "descricao", { tipo: "area", linhas: 3 }),
          h("button", { class: "bt", disabled: !!R.ocupado || !S.online, onclick: proporModelo }, R.ocupado || "Propor título e estrutura (IA)"));
        if (R.prop) {
          var P = R.prop;
          cartaoTipo.append(h("div", { class: "prop" },
            h("p", { class: "mut" }, "Proposta da IA, só de estrutura. Valide e ajuste antes de salvar."),
            ligado("Nome do modelo", P, "nome"), ligado("Título da capa", P, "titulo_capa"), ligado("Tema (subtítulo da capa)", P, "tema"),
            ligado("Nome do item 3", P, "rotulo_item3"),
            ligado("Subitens do item 3 por", P, "agrupar_por", { tipo: "select", opcoes: [["periodo", "período (semana)"], ["dia", "dia de visita"], ["sistema", "sistema ou ambiente"], ["local", "pavimento ou local"]] }),
            ligado("Título dos subitens ({periodo}, {data}, {sistema} ou {local})", P, "rotulo_subitem"),
            ligado("Incluir item 4, proposta de correção, por padrão", P, "tem_item4", { tipo: "check" }),
            ligado("Frase do encerramento (\"O presente ...\")", P, "tipo_encerramento"),
            ligado("Instruções de estilo para a IA", P, "instrucoes_ia", { tipo: "area", linhas: 4 }),
            h("button", { class: "bt", onclick: salvarModelo }, "Salvar como modelo e usar")));
        }
      }
    }
    var cartaoDados = h("div", { class: "cartao" }, h("h2", {}, "Período e dados"),
      h("div", { class: "linha" }, ligado("De", R, "de", { tipo: "date", aoMudar: function () { render(); } }), ligado("Até", R, "ate", { tipo: "date", aoMudar: function () { render(); } })),
      modelo && !modelo.inclui_periodo ? ligado("Tema da vistoria (subtítulo da capa)", R, "tema") : null,
      (modelo && modelo.layout === "obra") ? null : (modelo && modelo.id === "fiscalizacao")
        ? h("p", { class: "mut" }, "Fiscalização: as orientações ditadas entram como texto corrido no item 3. Este tipo de relatório não tem item 4.")
        : ligado("Incluir item 4, proposta de correção (marque quando houver prescrição de reparo). As orientações ditadas só entram no relatório com o item 4 ligado.", R, "usar_item4", { tipo: "check" }),
      h("p", { class: "mut" }, pags.length + " página(s) de fotos no período" + (repetem ? ", " + repetem + " foto(s) repetem a legenda da anterior" : "") + (semLeg ? ", " + semLeg + " foto(s) sem legenda (primeira do dia)" : "") + ". Fotos ainda não enviadas ficam de fora."),
      (parseDia(R.ate) - parseDia(R.de)) / 86400000 > 45 ? h("div", { class: "aviso" }, "Período maior que 45 dias. Para o relatório mensal, use De e Até dentro do mês desejado.") : null);
    var chaveGer = "ger" + (R.id || "novo"), temTexto = R.conteudo.secoes.length || Object.keys(R.conteudo.resumos).length;
    var bGerar = h("button", { class: "bt", disabled: !!R.ocupado || !S.online || !modelo, onclick: function () { confirmar(chaveGer, gerarRascunho); } },
      R.ocupado || (S.confirmar === chaveGer ? "Confirmar: usar IA agora" + (temTexto ? " (substitui os textos)" : "") + "?" : (temTexto ? "Gerar rascunho de novo (IA)" : "Gerar rascunho com IA")));
    var resumoGer = h("div", { class: "aviso" }, "Este relatório: " + obra.nome_exibicao + " (" + nomeCliente(obra) + ") · " + (modelo ? modelo.nome : "sem modelo") + " · " +
      dataBR(R.de) + " a " + dataBR(R.ate) + ". Gerar o rascunho consome créditos de IA: confira se é a obra certa.");
    var partes = [S.msg ? h("div", { class: "aviso" }, S.msg) : null, R.aviso ? h("div", { class: "aviso" }, R.aviso) : null,
      h("div", { class: "linha" }, h("button", { class: "bt sec pe", onclick: function () { S.rel = null; render(); } }, "‹ Voltar"),
        h("span", { class: "tag " + (R.status === "aprovado" ? "env" : "pen") }, R.status === "aprovado" ? "Aprovado" : "Rascunho")),
      cartaoTipo, cartaoDados, (modelo && modelo.layout === "obra") ? cartaoChuva(R) : null, resumoGer, bGerar];
    var custo = custoUS(R.uso_ia);
    if (custo > 0) partes.push(h("p", { class: "mut" }, "Uso de IA neste relatório: cerca de US$ " + custo.toFixed(3) + " (estimativa pelos tokens usados)."));
    if (temTexto) {
      if (!(modelo && modelo.layout === "obra")) partes.push(h("div", { class: "cartao" }, h("h2", {}, "Resumos das páginas (item 2)"),
        pags.map(function (p) {
          var txt = R.conteudo.resumos[p.chave] || "", cont = h("div", { class: "cont" + (txt.length > LIMITE_LEGENDA ? " ex" : "") }, txt.length + "/" + LIMITE_LEGENDA);
          var ta = h("textarea", { rows: 3, value: txt, oninput: function (e) { R.conteudo.resumos[p.chave] = e.target.value; cont.textContent = e.target.value.length + "/" + LIMITE_LEGENDA; cont.className = "cont" + (e.target.value.length > LIMITE_LEGENDA ? " ex" : ""); } });
          return h("div", { class: "campo" }, h("label", {}, "Semana " + rotuloPeriodoSemana(p.semana) + ", página " + p.n),
            h("div", { class: "faixa" }, p.fotos.map(function (f) { var u = S.minis.get(f.id); return u ? h("img", { src: u, alt: "" }) : h("span", { class: "mini-vz" }, "foto"); })), ta, cont);
        })));
      var c3 = [h("h2", {}, "Item 3: " + (modelo ? modelo.rotulo_item3 : "")),
        h("p", { class: "mut" }, "A abertura do item 3 é um texto padrão. Os títulos abaixo podem ser editados.")];
      R.conteudo.secoes.forEach(function (s, i) {
        var n = pendentes(s.texto);
        c3.push(h("div", { class: "campo" }, h("label", {}, (s.visita ? s.visita + " · " : "3." + (i + 1)) + (n ? " (" + n + " a confirmar)" : "")),
          h("input", { type: "text", value: s.titulo || "", "aria-label": "Título do subitem", oninput: function (e) { s.titulo = e.target.value; } }),
          h("textarea", { rows: 6, value: s.texto || "", oninput: function (e) { s.texto = e.target.value; } })));
      });
      if (R.usar_item4 && !(modelo && (modelo.id === "fiscalizacao" || modelo.layout === "obra"))) {
        c3.push(h("h2", { style: "margin-top:16px" }, "Item 4: " + (modelo ? modelo.rotulo_item4 : "Proposta de correção")));
        var ditas = {};
        gruposDoPeriodo(modelo, R.de, R.ate).forEach(function (g) { ditas[g.chave] = g.itens.filter(function (x) { return (x.orientacao || "").trim(); }).length; });
        R.conteudo.secoes.forEach(function (s, i) {
          var n = pendentes(s.orientacoes), nd = ditas[s.chave];
          c3.push(h("div", { class: "campo" }, h("label", {}, "4." + (i + 1) + " " + (s.titulo || "") + (n ? " (a confirmar)" : "") +
              (nd === undefined ? "" : " · " + nd + " orientação(ões) ditada(s) nas fotos deste grupo")),
            h("textarea", { rows: 5, value: s.orientacoes || "", oninput: function (e) { s.orientacoes = e.target.value; } })));
        });
      }
      if ((R.conteudo.pendencias || []).length) c3.push(h("div", { class: "aviso" }, h("strong", {}, "Pendências indicadas pela IA:"), h("ul", {}, R.conteudo.pendencias.map(function (x) { return h("li", {}, x); }))));
      partes.push(h("div", { class: "cartao" }, c3));
      partes.push(h("div", { class: "cartao" },
        h("div", { class: "linha" },
          h("button", { class: "bt sec", disabled: !S.online, onclick: function () { salvarRel(false); } }, "Salvar rascunho"),
          h("button", { class: "bt", disabled: !S.online, onclick: function () { salvarRel(true); } }, "Aprovar")),
        h("button", { class: "bt sec", style: "margin-top:8px", disabled: !!S.exportando || !S.online,
          onclick: function () { exportar(R.de, R.ate, { status: R.status, modelo_id: R.modelo_id, tema: R.tema, periodo_ini: R.de, periodo_fim: R.ate, usar_item4: !!R.usar_item4 && R.modelo_id !== "fiscalizacao" && !ehObraModelo(R.modelo_id), conteudo: R.conteudo }); } },
          S.exportando || "Baixar pacote com este relatório (.zip)"),
        (modelo && modelo.layout === "obra") ? h("div", {},
          h("button", { class: "bt", style: "margin-top:8px", disabled: !!S.exportando || !S.online || R.status !== "aprovado", onclick: gerarWordE5 }, S.exportando || "Gerar relatório Word (E5)"),
          h("p", { class: "mut" }, R.status !== "aprovado" ? "Aprove o relatório para liberar o botão do Word." : "Monta o relatório no layout aprovado e baixa o .docx. O PDF é feito depois da revisão.")) : null,
        h("p", { class: "mut" }, "O pacote leva as fotos, as legendas, os textos desta tela e o cadastro da obra, para gerar o .docx.")));
    }
    return h("main", {}, partes);
  }

  // ---------------------------------------------------------------- clientes e obras
  var DEF_CLIENTE = [
    ["razao_social", "Razão social", "text", 1], ["documento", "CNPJ ou CPF", "text"], ["contato_nome", "Contato (nome)", "text"],
    ["contato_email", "E-mail do contato", "email"], ["contato_telefone", "Telefone do contato", "text"]
  ];
  var DEF_OBRA = [
    ["nome_exibicao", "Nome da obra na capa (ex.: COLISEU RESIDENCE)", "text", 1], ["nome_no_texto", "Nome da obra nas frases (ex.: Coliseu Residence)", "text", 1],
    ["titulo_relatorio", "Título do relatório", "text", 1], ["localizacao", "Endereço completo da obra", "textarea", 1],
    ["cidade_assinatura", "Cidade de assinatura", "text"], ["numero_contrato", "Número do contrato", "text"],
    ["escopo", "Escopo contratado", "textarea"], ["periodicidade", "Periodicidade das vistorias", "select", 0, ["semanal", "quinzenal", "mensal", "sob demanda"]],
    ["objetivo", "Objetivo da vistoria (item 1 do relatório)", "textarea"], ["legenda_mapa", "Legenda do mapa (Figura 1)", "text"],
    ["texto_item3", "Texto de abertura do item 3 ({nome_no_texto} é substituído)", "textarea"]
  ];
  var DEF_FICHA = [
    ["f_proprietario", "Proprietário(a)", "text"], ["f_resp_projeto", "Responsável pelo projeto arquitetônico (nome e CREA)", "text"],
    ["f_resp_execucao", "Responsável pela execução (empresa, nome e CREA)", "text"], ["f_localizacao", "Localização detalhada do item 1 (loteamento, bairro, lote e quadra)", "textarea"],
    ["f_lat", "Latitude da obra (ex.: -24.9555), para buscar a chuva", "text"], ["f_lon", "Longitude da obra (ex.: -53.4552)", "text"],
    ["f_legenda_fig1", "Legenda da Figura 1", "text"], ["f_legenda_fig2", "Legenda da Figura 2", "text"],
    ["f_empresa", "Empresa que emite o relatório (ex.: E5 Engenharia)", "text"], ["f_assinante_nome", "Assinante (nome)", "text"],
    ["f_assinante_cargo", "Assinante (cargo)", "text"], ["f_assinante_crea", "Assinante (CREA)", "text"]
  ];
  var TIPOS = [{ id: "consultoria", rot: "Consultoria Técnica" }, { id: "fiscalizacao", rot: "Fiscalização de obra" }, { id: "outros", rot: "Outros tipos" }, { id: "obra", rot: "Relatório de obra" }];
  function tipoDe(o) { return (o && o.tipo_vistoria) || "fiscalizacao"; }
  function defObra() {
    if (!S.temTipo) return DEF_OBRA;
    return [DEF_OBRA[0], DEF_OBRA[1], ["tipo_vistoria", "Tipo de vistoria", "select", 1, TIPOS.map(function (t) { return [t.id, t.rot]; })]].concat(DEF_OBRA.slice(2));
  }
  function slug(t) { return (t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "obra"; }
  function campoForm(def, valor) {
    var el;
    if (def[2] === "textarea") { el = h("textarea", { rows: 3 }); el.value = valor || ""; }
    else if (def[2] === "select") {
      el = h("select", {}, [h("option", { value: "" }, "Selecione")].concat(def[4].map(function (o) { return Array.isArray(o) ? h("option", { value: o[0] }, o[1]) : h("option", { value: o }, o); })));
      el.value = valor || "";
    } else { el = h("input", { type: def[2] || "text" }); el.value = valor || ""; }
    el.setAttribute("data-f", def[0]);
    return { el: el, bloco: h("div", { class: "campo" }, h("label", {}, def[1] + (def[3] ? " *" : "")), el) };
  }
  function montarForm(defs, valores) {
    var m = {}, blocos = defs.map(function (d) { var c = campoForm(d, valores[d[0]]); m[d[0]] = c.el; return c.bloco; });
    return { blocos: blocos, ler: function () { var r = {}; defs.forEach(function (d) { r[d[0]] = m[d[0]].value.trim(); }); return r; } };
  }
  async function enviarArquivo(file, caminho) {
    await S.sb.storage.from("fotos").remove([caminho]);
    var r = await S.sb.storage.from("fotos").upload(caminho, file, { contentType: file.type, upsert: false });
    if (r.error) throw r.error;
    return caminho;
  }
  function extDe(file) { return file.type === "image/png" ? ".png" : ".jpg"; }
  async function carregarLogos() {
    var caminhos = S.clientes.filter(function (c) { return c.logo_path && !S.logos[c.logo_path]; }).map(function (c) { return c.logo_path; });
    if (!caminhos.length || !S.online || !S.sb) return;
    var r = await S.sb.storage.from("fotos").createSignedUrls(caminhos, 3600);
    if (r.data) r.data.forEach(function (x) { if (x.signedUrl) S.logos[x.path] = x.signedUrl; });
  }
  function exigeOnline() {
    if (S.online) return false;
    S.msg = "Cadastros precisam de internet. Conecte-se e tente novamente."; render(); return true;
  }

  // ---------------------------------------------------------------- aba E5 (relatório de obra, layout próprio)
  function clienteE5() {
    return S.clientes.find(function (c) { return /(^|[^a-z0-9])e5([^a-z0-9]|$)/i.test(c.razao_social || ""); }) || null;
  }
  function telaE5() {
    var obras = S.obras.filter(function (o) { return tipoDe(o) === "obra"; }).sort(function (a, b) { return (a.nome_exibicao || "").localeCompare(b.nome_exibicao || ""); });
    var ce5 = clienteE5();
    function ir(o, aba, passo) { S.obraId = o.id; guardado("obra", o.id); S.rel = null; if (passo) { S.passo = passo; guardado("passo", passo); } irPara(aba); }
    return h("main", {},
      S.msg ? h("div", { class: "aviso" }, S.msg) : null,
      h("div", { class: "linha" }, h("h2", {}, "Obras E5 Engenharia"),
        h("button", { class: "bt pe", style: "flex:0 0 auto", onclick: function () {
          if (!ce5) { S.msg = "Cadastre primeiro o cliente E5 em Clientes e obras."; render(); return; }
          S.aba = "clientes"; S.clienteSel = ce5.id; S.obraSel = "nova"; S.msg = ""; render(); window.scrollTo(0, 0);
        } }, "Nova obra E5")),
      h("p", { class: "mut" }, "Relatórios de obra no modelo da E5 (capa, chuva do mês, registros por pavimento). Separado das demais vistorias."),
      obras.length ? obras.map(function (o) {
        var ult = ultimaVistoria(o.id), pend = S.fila.filter(function (p) { return p.obra_id === o.id; }).length;
        return h("div", { class: "cartao" },
          h("strong", {}, o.nome_exibicao),
          h("div", { class: "mut" }, (ult ? "última vistoria " + dataBR(ult).slice(0, 5) : "sem fotos ainda") + (o.ativa === false ? " · inativa" : "")),
          pend ? h("span", { class: "tag pen" }, pend + " a enviar") : null,
          h("div", { class: "linha", style: "margin-top:8px;gap:6px" },
            h("button", { class: "bt", onclick: function () { ir(o, "regs", "registros"); } }, "Fotografar"),
            h("button", { class: "bt sec", onclick: function () { ir(o, "relatorios"); } }, "Relatório"),
            h("button", { class: "bt sec", onclick: function () { S.obraId = o.id; guardado("obra", o.id); S.aba = "clientes"; S.clienteSel = o.cliente_id; S.obraSel = o.id; S.msg = ""; render(); window.scrollTo(0, 0); } }, "Ficha")));
      }) : h("p", { class: "mut" }, "Nenhuma obra E5 cadastrada. Toque em Nova obra E5."));
  }

  function telaClientes() {
    if (S.obraSel) return telaObra();
    if (S.clienteSel) return telaCliente();
    var lista = S.clientes.slice().sort(function (a, b) {
      var ia = clienteInativo(a) ? 1 : 0, ib = clienteInativo(b) ? 1 : 0;
      return ia - ib || a.razao_social.localeCompare(b.razao_social);
    });
    return h("main", {},
      S.msg ? h("div", { class: "aviso" }, S.msg) : null,
      h("div", { class: "linha" }, h("h2", {}, "Clientes de vistoria"), h("button", { class: "bt pe", style: "flex:0 0 auto", onclick: function () { S.clienteSel = "novo"; S.msg = ""; render(); } }, "Novo cliente")),
      lista.length ? lista.map(function (c) {
        var obras = S.obras.filter(function (o) { return o.cliente_id === c.id; });
        return h("div", { class: "cartao cli", onclick: function () { S.clienteSel = c.id; S.msg = ""; render(); } },
          S.logos[c.logo_path] ? h("img", { class: "logo-c", src: S.logos[c.logo_path], alt: "" }) : h("div", { class: "logo-c ini" }, c.razao_social.slice(0, 1)),
          h("div", {}, h("strong", {}, c.razao_social), clienteInativo(c) ? h("span", { class: "tag pen", style: "margin-left:6px" }, "Inativo") : null, h("div", { class: "mut" }, [c.documento, c.contato_nome].filter(Boolean).join(" | ")),
            h("div", { class: "mut" }, obras.length + (obras.length === 1 ? " obra" : " obras") + (obras.length ? ": " + obras.map(function (o) { return o.nome_exibicao; }).join(", ") : ""))));
      }) : h("p", { class: "mut" }, "Nenhum cliente cadastrado."),
      obrasSemCliente());
  }
  // obras sem cliente vinculado (ou com cliente que não existe mais): não aparecem em nenhum cliente, então ficam aqui
  function obrasSemCliente() {
    var orfas = S.obras.filter(function (o) { return !o.cliente_id || !S.clientes.some(function (c) { return c.id === o.cliente_id; }); });
    if (!orfas.length) return null;
    return h("div", { class: "cartao", style: "margin-top:16px" },
      h("h2", {}, "Obras sem cliente vinculado"),
      h("p", { class: "mut" }, "Abra a obra para vincular a um cliente ou, se for cadastro de teste, excluir (só admin, e só depois de apagar as fotos)."),
      orfas.map(function (o) {
        return h("div", { class: "cli", onclick: function () { S.clienteSel = null; S.obraSel = o.id; S.msg = ""; render(); window.scrollTo(0, 0); } },
          h("div", {}, h("strong", {}, o.nome_exibicao), h("div", { class: "mut" }, [o.cliente, o.ativa === false ? "inativa" : ""].filter(Boolean).join(" | "))));
      }));
  }

  function telaCliente() {
    var novo = S.clienteSel === "novo", c = novo ? {} : (S.clientes.find(function (x) { return x.id === S.clienteSel; }) || {});
    var form = montarForm(DEF_CLIENTE, c), logo = h("input", { type: "file", accept: "image/png,image/jpeg", "data-arq": "c_logo" });
    async function salvar() {
      if (exigeOnline()) return;
      var reg = form.ler();
      if (!reg.razao_social) { S.msg = "Informe a razão social."; render(); return; }
      try {
        var id = novo ? novoId() : c.id;
        var r = novo ? await S.sb.from("clientes").insert(Object.assign({ id: id }, reg)) : await S.sb.from("clientes").update(reg).eq("id", id);
        if (r.error) throw r.error;
        if (logo.files[0]) {
          var cam = await enviarArquivo(logo.files[0], "clientes/" + id + "/logo" + extDe(logo.files[0]));
          var u = await S.sb.from("clientes").update({ logo_path: cam }).eq("id", id);
          if (u.error) throw u.error;
        }
        if (!novo) await S.sb.from("obras").update({ cliente: reg.razao_social.toUpperCase() }).eq("cliente_id", id);
        S.clienteSel = id; S.msg = "Cliente salvo."; guardado("rasc_form", ""); S.rascPend = null;
        await carregarNuvem(); await carregarLogos();
      } catch (e) { S.msg = "Erro ao salvar: " + msgErro(e); }
      render();
    }
    var obras = novo ? [] : S.obras.filter(function (o) { return o.cliente_id === c.id; });
    return h("main", {},
      S.msg ? h("div", { class: "aviso" }, S.msg) : null,
      h("button", { class: "bt sec pe", onclick: function () { S.clienteSel = null; S.msg = ""; render(); } }, "‹ Voltar aos clientes"),
      h("div", { class: "cartao" },
        h("h2", {}, novo ? "Novo cliente" : "Cliente"),
        form.blocos,
        h("div", { class: "campo" }, h("label", {}, "Logo do cliente (PNG ou JPG, opcional" + (c.logo_path ? "; já enviada, escolha outra para trocar" : "") + ")"), logo),
        S.logos[c.logo_path] ? h("img", { class: "logo-prev", src: S.logos[c.logo_path], alt: "Logo" }) : null,
        h("button", { class: "bt", onclick: salvar }, "Salvar cliente")),
      novo ? h("p", { class: "mut" }, "Salve o cliente para cadastrar as obras dele.") : h("div", { class: "cartao" },
        h("div", { class: "linha" }, h("h2", {}, "Obras deste cliente"), h("button", { class: "bt pe", style: "flex:0 0 auto", onclick: function () { S.obraSel = "nova"; S.msg = ""; render(); } }, "Nova obra")),
        obras.length ? obras.map(function (o) {
          return h("div", { class: "cli", onclick: function () { S.obraSel = o.id; S.msg = ""; render(); } },
            h("div", {}, h("strong", {}, o.nome_exibicao), h("div", { class: "mut" }, [o.numero_contrato ? "Contrato " + o.numero_contrato : "", o.periodicidade, o.ativa === false ? "inativa" : ""].filter(Boolean).join(" | "))));
        }) : h("p", { class: "mut" }, "Nenhuma obra cadastrada para este cliente.")),
      novo ? null : blocoSituacaoCliente(c, obras));
  }

  // ---------------------------------------------------------------- situação do cliente: inativo (pausa) e exclusão
  // Inativo: esconde o cliente e as obras dele do app de campo e do painel, sem apagar nada (obra paralisada, que pode voltar).
  // Excluir: só administradora e só depois de apagar todas as fotos das obras do cliente (consultoria pontual encerrada).
  function clienteInativo(c, obras) {
    obras = obras || S.obras.filter(function (o) { return o.cliente_id === c.id; });
    return c.ativo === false || (obras.length > 0 && obras.every(function (o) { return o.ativa === false; }));
  }
  function fotosDoCliente(obras) {
    var ids = {}; obras.forEach(function (o) { ids[o.id] = 1; });
    return S.regs.filter(function (r) { return ids[r.obra_id]; }).length + S.fila.filter(function (p) { return ids[p.obra_id]; }).length;
  }
  async function definirClienteInativo(c, inativo) {
    if (exigeOnline()) return;
    var ids = S.obras.filter(function (o) { return o.cliente_id === c.id; }).map(function (o) { return o.id; });
    try {
      if (S.temAtivoCli) { var r = await S.sb.from("clientes").update({ ativo: !inativo }).eq("id", c.id); if (r.error) throw r.error; }
      if (ids.length) { var r2 = await S.sb.from("obras").update({ ativa: !inativo }).in("id", ids); if (r2.error) throw r2.error; }
      S.msg = inativo ? "Cliente marcado como inativo. Ele e as obras dele saíram do app de campo e do painel; nada foi apagado." : "Cliente reativado, com todas as obras dele.";
      await carregarNuvem();
    } catch (e) { S.msg = "Erro ao alterar a situação: " + msgErro(e); }
    render();
  }
  // apaga relatórios, arquivos de cadastro e as obras (as fotos já precisam ter sido apagadas)
  async function removerObras(obras) {
    var ids = obras.map(function (o) { return o.id; }), tira = [];
    obras.forEach(function (o) {
      [o.imagem_capa, o.imagem_mapa, (o.ficha || {}).logo_path, (o.ficha || {}).fig1_path, (o.ficha || {}).fig2_path].forEach(function (p) { if (p) tira.push(p); });
    });
    for (var k = 0; k < ids.length; k++) {
      try {
        var ls = await S.sb.storage.from("fotos").list("obras/" + ids[k]);
        (ls.data || []).forEach(function (f) { tira.push("obras/" + ids[k] + "/" + f.name); });
      } catch (e0) { /* segue */ }
    }
    if (ids.length) {
      var d1 = await S.sb.from("relatorios").delete().in("obra_id", ids); if (d1.error) throw d1.error;
      var d2 = await S.sb.from("obras").delete().in("id", ids); if (d2.error) throw d2.error;
    }
    try { if (tira.length) await S.sb.storage.from("fotos").remove(tira.filter(function (p) { return p && p.indexOf("/") > 0; })); } catch (e1) { /* arquivos soltos não travam */ }
    ids.forEach(function (id) { guardado("exp_" + id, ""); });
    if (ids.indexOf(S.obraId) >= 0) { S.obraId = null; guardado("obra", ""); }
  }
  function erroExcluir(e) {
    return "Não foi possível excluir: " + msgErro(e) + (/policy|permission|denied|row-level/i.test(msgErro(e)) ? " (falta rodar o script 06 no Supabase)" : "");
  }
  async function excluirCliente(c) {
    if (exigeOnline()) return;
    var obras = S.obras.filter(function (o) { return o.cliente_id === c.id; });
    if (!ehAdmin()) { S.msg = "Só a administradora exclui clientes."; render(); return; }
    if (fotosDoCliente(obras)) { S.msg = "Apague antes todas as fotos das obras deste cliente."; render(); return; }
    S.apagando = "Excluindo..."; render();
    try {
      await removerObras(obras);
      var d3 = await S.sb.from("clientes").delete().eq("id", c.id); if (d3.error) throw d3.error;
      if (c.logo_path) { try { await S.sb.storage.from("fotos").remove([c.logo_path]); } catch (e2) { /* ok */ } }
      S.clienteSel = null; S.obraSel = null; S.apagando = "";
      S.msg = "Cliente " + c.razao_social + " excluído, com " + obras.length + " obra(s).";
      await carregarNuvem();
    } catch (e) { S.apagando = ""; S.msg = erroExcluir(e); }
    render();
  }
  // ---- situação de cada obra do cliente: ativa, inativa (paralisada) ou excluída
  async function definirObraInativa(o, inativo) {
    if (exigeOnline()) return;
    try {
      var r = await S.sb.from("obras").update({ ativa: !inativo }).eq("id", o.id); if (r.error) throw r.error;
      S.msg = inativo ? "Obra marcada como inativa: saiu do app de campo e do painel; nada foi apagado." : "Obra reativada.";
      await carregarNuvem();
    } catch (e) { S.msg = "Erro ao alterar a situação: " + msgErro(e); }
    render();
  }
  async function excluirObra(o) {
    if (exigeOnline()) return;
    if (!ehAdmin()) { S.msg = "Só a administradora exclui obras."; render(); return; }
    if (fotosDoCliente([o])) { S.msg = "Apague antes todas as fotos desta obra."; render(); return; }
    S.apagando = "Excluindo..."; render();
    try {
      await removerObras([o]);
      S.obraSel = null; S.apagando = ""; S.msg = "Obra " + o.nome_exibicao + " excluída.";
      await carregarNuvem();
    } catch (e) { S.apagando = ""; S.msg = erroExcluir(e); }
    render();
  }
  function blocoSituacaoObra(o) {
    if (!ehAdmin()) return null;
    var inativa = o.ativa === false, nf = fotosDoCliente([o]), nrel = S.relatorios.filter(function (r) { return r.obra_id === o.id; }).length, chave = "inato" + o.id;
    var inp = h("input", { type: "text", placeholder: "Digite EXCLUIR", autocapitalize: "characters", autocomplete: "off" });
    var bt = h("button", { class: "bt perigo", disabled: true, onclick: function () { if (inp.value.trim().toUpperCase() === "EXCLUIR" && !S.apagando) excluirObra(o); } }, S.apagando || "Excluir obra definitivamente");
    inp.oninput = function () { bt.disabled = inp.value.trim().toUpperCase() !== "EXCLUIR" || !!S.apagando; };
    return h("div", {},
      h("div", { class: "cartao", style: "margin-top:16px" },
        h("h2", {}, "Situação da obra"),
        h("p", { class: "mut" }, inativa
          ? "Esta obra está inativa: não aparece no app de campo nem no painel. Tudo continua guardado."
          : "Use Inativa quando esta obra estiver paralisada e puder ser retomada: ela sai do app de campo e do painel, e nada é apagado. As outras obras do cliente não mudam."),
        h("button", { class: "bt sec", onclick: function () { confirmar(chave, function () { definirObraInativa(o, !inativa); }); } },
          S.confirmar === chave ? "Confirmar?" : (inativa ? "Reativar obra" : "Marcar obra como inativa"))),
      h("div", { class: "cartao", style: "margin-top:16px" },
        h("h2", {}, "Excluir obra"),
        nf ? h("p", { class: "mut" }, "Para excluir, apague antes as " + nf + " foto(s) desta obra: em Vistoria, abra a obra e use \"Apagar todas as fotos desta vistoria\" (fim da tela). Depois volte aqui.")
          : h("p", { class: "mut" }, "Para obras de consultoria pontual ou contrato encerrado, sem retorno previsto. Serão excluídos o cadastro da obra" + (nrel ? " e " + nrel + " relatório(s) gerado(s) no app" : "") + ". Não há como desfazer. O cliente e as outras obras dele não são afetados, e o que você guardou no Drive também não."),
        nf ? null : h("div", { class: "campo" }, inp),
        nf ? null : bt));
  }
  function blocoSituacaoCliente(c, obras) {
    if (!ehAdmin()) return null;
    var inativo = clienteInativo(c, obras), nf = fotosDoCliente(obras), nrel = S.relatorios.filter(function (r) { return obras.some(function (o) { return o.id === r.obra_id; }); }).length;
    var chave = "inat" + c.id;
    var inp = h("input", { type: "text", placeholder: "Digite EXCLUIR", autocapitalize: "characters", autocomplete: "off" });
    var bt = h("button", { class: "bt perigo", disabled: true, onclick: function () { if (inp.value.trim().toUpperCase() === "EXCLUIR" && !S.apagando) excluirCliente(c); } }, S.apagando || "Excluir cliente definitivamente");
    inp.oninput = function () { bt.disabled = inp.value.trim().toUpperCase() !== "EXCLUIR" || !!S.apagando; };
    return h("div", {},
      h("div", { class: "cartao", style: "margin-top:16px" },
        h("h2", {}, "Situação do cliente"),
        h("p", { class: "mut" }, inativo
          ? "Este cliente está inativo: ele e as obras dele não aparecem no app de campo nem no painel. Tudo continua guardado."
          : "Use Inativo quando a obra estiver paralisada e puder ser retomada: o cliente e as obras saem do app de campo e do painel, e nada é apagado."),
        !S.temAtivoCli ? h("p", { class: "mut" }, "Dica: rode o script 06 no Supabase para o app guardar também o status do cliente sem obras.") : null,
        h("button", { class: "bt sec", onclick: function () { confirmar(chave, function () { definirClienteInativo(c, !inativo); }); } },
          S.confirmar === chave ? "Confirmar?" : (inativo ? "Reativar cliente" : "Marcar cliente como inativo"))),
      h("div", { class: "cartao", style: "margin-top:16px" },
        h("h2", {}, "Excluir cliente"),
        nf ? h("p", { class: "mut" }, "Para excluir, apague antes as " + nf + " foto(s) das obras deste cliente: em Vistoria, abra a obra e use \"Apagar todas as fotos desta vistoria\" (fim da tela). Depois volte aqui.")
          : h("p", { class: "mut" }, "Para clientes de consultoria pontual ou contratos encerrados, sem retorno previsto. Serão excluídos o cadastro do cliente, " + obras.length + " obra(s)" + (nrel ? " e " + nrel + " relatório(s) gerado(s) no app" : "") + ". Não há como desfazer. Os arquivos que você guardou no Drive não são afetados."),
        nf ? null : h("div", { class: "campo" }, inp),
        nf ? null : bt));
  }

  function telaObra() {
    var novo = S.obraSel === "nova", cli = S.clientes.find(function (x) { return x.id === S.clienteSel; }) || {};
    var o = novo ? { titulo_relatorio: "RELATÓRIO DE FISCALIZAÇÃO DE OBRA", legenda_mapa: "Figura 1: Localização da edificação objeto da vistoria.", cidade_assinatura: "", ativa: true,
      texto_item3: "O presente relatório tem por objetivo acompanhar e documentar, por meio de inspeção visual e registro fotográfico, os serviços em execução no {nome_no_texto}, ", objetivo: "Fiscalização da obra." } : (S.obras.find(function (x) { return x.id === S.obraSel; }) || {});
    var copiadaDe = null;
    if (novo) {      // nova obra de um cliente que já tem obra de relatório de obra: herda empresa, logo, assinante e cidade
      var irmas = S.obras.filter(function (x) { return x.cliente_id === cli.id && x.tipo_vistoria === "obra" && x.ficha && Object.keys(x.ficha).length; });
      var src = irmas.length ? irmas[irmas.length - 1] : null;
      if (src) {
        copiadaDe = src.nome_exibicao; o.tipo_vistoria = "obra"; o.cidade_assinatura = src.cidade_assinatura || o.cidade_assinatura; o.titulo_relatorio = src.titulo_relatorio || o.titulo_relatorio;
        o.ficha = {}; ["empresa", "assinante_nome", "assinante_cargo", "assinante_crea", "logo_path", "cores", "cidade_assinatura"].forEach(function (k) { if (src.ficha[k]) o.ficha[k] = src.ficha[k]; });
      }
      else if (clienteE5() && clienteE5().id === cli.id) { o.tipo_vistoria = "obra"; o.titulo_relatorio = "RELATÓRIO DE OBRA"; o.cidade_assinatura = "Cascavel"; o.ficha = { empresa: "E5 Engenharia", assinante_nome: "Gerson A. Uhry", assinante_cargo: "Engenheiro Civil", assinante_crea: "CREA-PR 93.985/D" }; }
    }
    var form = montarForm(defObra(), o), capa = h("input", { type: "file", accept: "image/jpeg,image/png", "data-arq": "o_capa" }), mapa = h("input", { type: "file", accept: "image/jpeg,image/png", "data-arq": "o_mapa" });
    var ativa = h("input", { type: "checkbox", "data-f": "ativa" }); ativa.checked = o.ativa !== false;
    var fi = o.ficha || {}, fvals = {}; Object.keys(fi).forEach(function (k) { fvals["f_" + k] = fi[k]; });
    var formFicha = S.temFicha ? montarForm(DEF_FICHA, fvals) : null;
    var fLogo = h("input", { type: "file", accept: "image/png,image/jpeg", "data-arq": "o_logo" }), fFig1 = h("input", { type: "file", accept: "image/jpeg,image/png", "data-arq": "o_fig1" }), fFig2 = h("input", { type: "file", accept: "image/jpeg,image/png", "data-arq": "o_fig2" });
    async function salvar() {
      if (exigeOnline()) return;
      var reg = form.ler();
      if (S.temTipo && !reg.tipo_vistoria) reg.tipo_vistoria = "fiscalizacao";
      if (!reg.nome_exibicao || !reg.nome_no_texto || !reg.titulo_relatorio || !reg.localizacao) { S.msg = "Preencha os campos obrigatórios (*)."; render(); return; }
      reg.numero_contrato = reg.numero_contrato || null; reg.escopo = reg.escopo || null; reg.periodicidade = reg.periodicidade || null;
      reg.ativa = ativa.checked; if (cli.id) { reg.cliente_id = cli.id; reg.cliente = (cli.razao_social || "").toUpperCase(); }
      reg.cidade_assinatura = reg.cidade_assinatura || "";
      try {
        var id = o.id;
        if (novo) { id = slug(reg.nome_exibicao); var base = id, n = 2; while (S.obras.some(function (x) { return x.id === id; })) id = base + "-" + (n++); }
        reg.id = id;
        if (capa.files[0]) reg.imagem_capa = await enviarArquivo(capa.files[0], "obras/" + id + "/capa" + extDe(capa.files[0]));
        if (mapa.files[0]) reg.imagem_mapa = await enviarArquivo(mapa.files[0], "obras/" + id + "/mapa" + extDe(mapa.files[0]));
        if (formFicha) {
          var fn = Object.assign({}, fi), lido = formFicha.ler();
          Object.keys(lido).forEach(function (k) { fn[k.slice(2)] = lido[k]; });
          if (fLogo.files[0]) fn.logo_path = await enviarArquivo(fLogo.files[0], "obras/" + id + "/logo" + extDe(fLogo.files[0]));
          if (fFig1.files[0]) fn.fig1_path = await enviarArquivo(fFig1.files[0], "obras/" + id + "/fig1" + extDe(fFig1.files[0]));
          if (fFig2.files[0]) fn.fig2_path = await enviarArquivo(fFig2.files[0], "obras/" + id + "/fig2" + extDe(fFig2.files[0]));
          reg.ficha = fn;
        }
        var r = novo ? await S.sb.from("obras").insert(reg) : await S.sb.from("obras").update(reg).eq("id", id);
        if (r.error) throw r.error;
        S.obraSel = id; S.obraId = id; guardado("obra", id); S.msg = "Obra salva."; guardado("rasc_form", ""); S.rascPend = null;
        await carregarNuvem();
      } catch (e) { S.msg = "Erro ao salvar: " + msgErro(e); }
      render();
    }
    return h("main", {},
      S.msg ? h("div", { class: "aviso" }, S.msg) : null,
      h("button", { class: "bt sec pe", onclick: function () { S.obraSel = null; S.msg = ""; render(); } }, "‹ Voltar ao cliente"),
      h("div", { class: "cartao" },
        h("h2", {}, (novo ? "Nova obra" : "Obra") + " | " + (cli.razao_social || "")),
        copiadaDe ? h("p", { class: "mut" }, "Empresa, assinante, logo e cidade foram copiados de " + copiadaDe + ". Preencha só o que é desta obra.") : null,
        form.blocos,
        h("div", { class: "campo" }, h("label", { class: "chk" }, ativa, "Obra ativa (aparece no app de campo e no painel)")),
        h("div", { class: "campo" }, h("label", {}, "Imagem de capa do relatório (opcional; atual: " + (o.imagem_capa ? "enviada" : "padrão") + ")"), capa),
        h("div", { class: "campo" }, h("label", {}, "Mapa de localização, Figura 1 (atual: " + (o.imagem_mapa ? "enviado" : "nenhum") + ")"), mapa),
        formFicha ? h("div", { class: "prop" },
          h("h2", {}, "Dados do relatório de obra (só para o tipo Relatório de obra)"), formFicha.blocos,
          h("div", { class: "campo" }, h("label", {}, "Logo da empresa, PNG (atual: " + (fi.logo_path ? "enviado" : "nenhum") + ")"), fLogo),
          h("div", { class: "campo" }, h("label", {}, "Figura 1 do item 1, ex.: GeoPortal (atual: " + (fi.fig1_path ? "enviada" : "nenhuma") + ")"), fFig1),
          h("div", { class: "campo" }, h("label", {}, "Figura 2 do item 1, vista aérea (atual: " + (fi.fig2_path ? "enviada" : "nenhuma") + ")"), fFig2)) : null,
        h("button", { class: "bt", onclick: salvar }, "Salvar obra")),
      novo ? null : blocoSituacaoObra(o));
  }

  // ---------------------------------------------------------------- usuários
  function telaUsuarios() {
    var MODS = [["vistoria", "Vistoria"], ["manual", "Manual"], ["laudo", "Laudo"]];
    var linhas = S.perfis.slice().sort(function (a, b) { return (a.email || "").localeCompare(b.email || ""); }).map(function (p) {
      var eu = S.user && p.user_id === S.user.id;
      var nome = h("input", { type: "text", placeholder: "Nome" }); nome.value = p.nome || "";
      var papel = h("select", {}, h("option", { value: "equipe" }, "Equipe"), h("option", { value: "admin" }, "Administradora")); papel.value = p.papel;
      var ativo = h("input", { type: "checkbox" }); ativo.checked = p.ativo !== false;
      if (eu) { papel.setAttribute("disabled", ""); ativo.setAttribute("disabled", ""); }
      var mods = MODS.map(function (m) { var c = h("input", { type: "checkbox" }); c.checked = (p.modulos || []).indexOf(m[0]) >= 0; c._m = m[0]; return c; });
      return h("div", { class: "cartao" },
        h("strong", {}, p.email || p.user_id), eu ? h("span", { class: "mut" }, " (você)") : null,
        h("div", { class: "campo" }, h("label", {}, "Nome"), nome),
        h("div", { class: "linha" }, h("div", { class: "campo" }, h("label", {}, "Perfil"), papel), h("label", { class: "chk" }, ativo, "Acesso ativo")),
        h("div", { class: "chk-linha" }, mods.map(function (c, i) { return h("label", { class: "chk" }, c, MODS[i][1]); })),
        h("p", { class: "mut" }, "Administradora vê todos os módulos. Para equipe, marque os módulos liberados."),
        h("button", { class: "bt pe", onclick: async function () {
          if (exigeOnline()) return;
          var r = await S.sb.from("perfis").update({ nome: nome.value.trim() || null, papel: papel.value, ativo: ativo.checked, modulos: mods.filter(function (c) { return c.checked; }).map(function (c) { return c._m; }) }).eq("user_id", p.user_id);
          S.msg = r.error ? "Erro ao salvar: " + msgErro(r.error) : "Usuário atualizado.";
          await carregarNuvem(); render();
        } }, "Salvar"));
    });
    return h("main", {}, S.msg ? h("div", { class: "aviso" }, S.msg) : null,
      h("div", { class: "aviso" }, "Para incluir uma pessoa nova: no Supabase, Authentication, Users, Add user (com Auto Confirm). Ela aparece aqui automaticamente, e você define o perfil e os módulos."),
      linhas);
  }

  function telaConta() {
    return h("main", {},
      S.msg ? h("div", { class: "aviso" }, S.msg) : null,
      h("div", { class: "cartao" },
        h("h2", {}, "Conta"),
        h("p", {}, S.user ? S.user.email : "-"), h("p", { class: "mut" }, "Perfil: " + (S.perfil ? S.perfil.papel : "-") + " | Versão " + CFG.VERSAO),
        h("button", { class: "bt sec", onclick: function () { sincronizar(true); } }, "Sincronizar agora"),
        h("p", {}),
        h("button", { class: "bt sec perigo", onclick: function () {
          if (S.fila.length && S.confirmar !== "sair") { S.msg = "Há " + S.fila.length + " foto(s) não enviada(s). Sair não apaga, mas só envie de novo após entrar. Toque novamente para sair."; confirmar("sair", sair); return; }
          sair();
        } }, "Sair")),
      h("div", { class: "aviso" }, "Dica: abra o app com internet antes de ir a campo, tire as fotos normalmente e, ao voltar a ter sinal, ele envia sozinho. Confira o contador de pendentes no topo."));
  }
  async function sair() { await S.sb.auth.signOut(); S.user = null; S.precisaLogin = true; S.confirmar = null; render(); }

  function telaLogin() {
    var em = h("input", { type: "email", autocomplete: "username", placeholder: "e-mail" }), sn = h("input", { type: "password", autocomplete: "current-password", placeholder: "senha" });
    var er = h("div", { class: "erro" });
    async function entrar() {
      er.textContent = "";
      if (!navigator.onLine) { er.textContent = "Para entrar pela primeira vez é preciso estar online."; return; }
      var r = await S.sb.auth.signInWithPassword({ email: em.value.trim(), password: sn.value });
      if (r.error) { er.textContent = /invalid/i.test(r.error.message) ? "E-mail ou senha incorretos." : msgErro(r.error); return; }
      S.user = r.data.user; S.precisaLogin = false; await iniciar();
    }
    return h("div", { class: "centro" },
      h("h1", { style: "letter-spacing:.14em;font-size:16px;color:var(--cinza)" }, "STUDIUM"), h("h2", {}, "Vistoria em campo"),
      h("div", { class: "campo" }, h("label", {}, "E-mail"), em), h("div", { class: "campo" }, h("label", {}, "Senha"), sn),
      er, h("button", { class: "bt", style: "width:100%", onclick: entrar }, "Entrar"));
  }

  function render() {
    if (S.arrastando) { pendRender = true; return; }           // não redesenha no meio de um arrasto de foto
    var a = document.activeElement;
    if (a && /^(TEXTAREA|INPUT|SELECT)$/.test(a.tagName) && app.contains(a) && a.type !== "checkbox" && a.type !== "file") { pendRender = true; return; }
    pendRender = false;
    var y = window.scrollY, tela, sig = S.aba + "|" + S.clienteSel + "|" + S.obraSel, rasc = null;
    var arqs = null;
    if (sig === S.sigAnt) {                       // mesma tela: não perde o que foi digitado nem o arquivo escolhido
      rasc = {}; arqs = {};
      app.querySelectorAll("[data-f]").forEach(function (e) { rasc[e.getAttribute("data-f")] = e.type === "checkbox" ? e.checked : e.value; });
      app.querySelectorAll("input[type=file][data-arq]").forEach(function (e) { if (e.files && e.files[0]) arqs[e.getAttribute("data-arq")] = e.files[0]; });
    } else if (S.rascPend && S.rascPend.sig === sig) { rasc = S.rascPend.valores; }   // reabriu o app: devolve o rascunho do formulário
    S.sigAnt = sig;
    if (S.precisaLogin || !S.user) { app.replaceChildren(telaLogin()); return; }
    if (S.aba !== "clientes" || (!S.clienteSel && !S.obraSel)) { S.rascPend = null; guardado("rasc_form", ""); }
    var id = S.aba;
    if (id === "inicio") tela = telaInicio();
    else if (id === "painel" && temModulo("vistoria")) tela = telaPainel();
    else if (id === "regs" && temModulo("vistoria")) tela = telaVistoria();
    else if (id === "relatorios" && temModulo("vistoria")) tela = telaRelatorios();
    else if (id === "clientes" && temModulo("vistoria")) tela = telaClientes();
    else if (id === "e5" && temModulo("vistoria")) tela = telaE5();
    else if (id === "usuarios" && ehAdmin()) tela = telaUsuarios();
    else if (id === "conta") tela = telaConta();
    else if (MENU.some(function (s) { return s.itens.some(function (i) { return i.id === id && i.breve; }) && temModulo(s.mod); })) tela = telaEmBreve(id);
    else tela = telaInicio();
    app.replaceChildren(h("div", { class: "shell" }, lateral(),
      h("div", { class: "vel" + (S.menuAberto ? " on" : ""), onclick: function () { S.menuAberto = false; render(); } }),
      h("div", { class: "conteudo" }, cabecalho(), tela, navegacao())));
    if (rasc) app.querySelectorAll("[data-f]").forEach(function (e) {
      var k = e.getAttribute("data-f"); if (!(k in rasc)) return;
      if (e.type === "checkbox") e.checked = !!rasc[k]; else e.value = rasc[k];
    });
    if (arqs) app.querySelectorAll("input[type=file][data-arq]").forEach(function (e) {
      var f = arqs[e.getAttribute("data-arq")]; if (!f) return;
      try { var dt = new DataTransfer(); dt.items.add(f); e.files = dt.files; } catch (x) { /* navegador sem suporte: escolher de novo */ }
    });
    window.scrollTo(0, y);
    if (S.novoId && id === "regs") {
      var alvo = document.getElementById("reg-" + S.novoId);
      if (alvo) {
        var topo = alvo.getBoundingClientRect().top + window.scrollY - 64;
        window.scrollTo(0, Math.max(0, topo)); alvo.classList.add("novo"); S.novoId = null;
        setTimeout(function () { alvo.classList.remove("novo"); }, 4000);
      }
    }
  }
    document.addEventListener("focusout", function () { setTimeout(function () { if (pendRender) render(); }, 150); });
  function guardarRascunhoForm() {
    if (S.aba !== "clientes" || (!S.clienteSel && !S.obraSel)) return;
    var v = {};
    app.querySelectorAll("[data-f]").forEach(function (e) { v[e.getAttribute("data-f")] = e.type === "checkbox" ? e.checked : e.value; });
    guardado("rasc_form", JSON.stringify({ sig: S.aba + "|" + S.clienteSel + "|" + S.obraSel, aba: S.aba, clienteSel: S.clienteSel, obraSel: S.obraSel, valores: v, ts: Date.now() }));
  }
  document.addEventListener("input", guardarRascunhoForm);
  document.addEventListener("change", guardarRascunhoForm);

  // ---------------------------------------------------------------- início
  async function iniciar() {
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e0) { /* sem suporte */ }   // pede ao navegador para não apagar fotos e textos guardados no aparelho
    await carregarLocal();
    setTimeout(retomarProcessamento, 1500);
    var hsh = (location.hash || "").replace("#/", "");
    if (hsh && tituloDe(hsh)) S.aba = hsh;
    try {
      var rf = JSON.parse(guardado("rasc_form") || "null");
      if (rf && rf.aba === "clientes" && Date.now() - rf.ts < 12 * 3600 * 1000 && (rf.clienteSel || rf.obraSel)) {
        S.aba = "clientes"; S.clienteSel = rf.clienteSel; S.obraSel = rf.obraSel; S.rascPend = rf;
        S.msg = "Recuperamos o que você tinha digitado. Confira, escolha de novo as imagens e salve.";
      }
    } catch (e) { /* sem rascunho */ }
    render();
    if (S.online) { await carregarNuvem(); sincronizar(); assinar(); }
  }
  function assinar() {
    if (S.canal || !S.sb) return;
    S.canal = S.sb.channel("regs").on("postgres_changes", { event: "*", schema: "public", table: "registros" }, function () {
      clearTimeout(timerRefresh); timerRefresh = setTimeout(carregarNuvem, 1500);
    }).subscribe();
  }

  async function main() {
    if ("serviceWorker" in navigator) { try { navigator.serviceWorker.register("sw.js"); } catch (e) { /* segue */ } }
    try { idb = await abrirIDB(); } catch (e) { app.textContent = "Este navegador não permite guardar dados offline. Abra no Chrome ou Safari, fora de abas anônimas."; return; }
    S.sb = supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "studium-vistoria-auth" } });
    window.addEventListener("online", function () { S.online = true; render(); sincronizar(); });
    window.addEventListener("offline", function () { S.online = false; render(); });
    setInterval(function () { if (S.fila.length || S.edicoes && Object.keys(S.edicoes).length) sincronizar(); }, 45000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) sincronizar(); });

    var ses = null;
    try { ses = (await S.sb.auth.getSession()).data.session; } catch (e) { /* offline */ }
    if (ses) { S.user = ses.user; guardado("user", JSON.stringify({ id: ses.user.id, email: ses.user.email })); }
    else {
      var u = null; try { u = JSON.parse(guardado("user") || "null"); } catch (e) { /* ignora */ }
      if (u && !navigator.onLine) S.user = u;           // abriu sem internet: segue com o último usuário
      else { S.precisaLogin = true; render(); return; }
    }
    await iniciar();
  }
  main();
})();
