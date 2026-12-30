import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

// ---------- o que dá para mudar facilmente ----------
const CLASSICAS = ['Nome', 'Animal', 'Fruta', 'Cor', 'CEP (cidade, estado ou país)', 'Objeto', 'Profissão', 'Comida', 'Carro', 'Marca', 'Parte do corpo', 'Filme ou série'];
const LIGADAS = 8; // as primeiras 8 já começam marcadas
const FACEIS = 'ABCDEFGHIJLMNOPRSTUV', DIFICEIS = 'KQWXYZ';
const PONTOS = { unica: 10, repetida: 5 };

const AQUI = path.dirname(fileURLToPath(import.meta.url)), PORT = process.env.PORT || 3000, SPEED = Number(process.env.SPEED) || 1; // SPEED só para testes
const MAX_JOGADORES = 30, MAX_SALAS = 500, MAX_CATS = 24, MAX_LIGADAS = 14;
const T = { sorteio: 4200, parou: 2600, conferir: 30000, placar: 15000 };

const ARQ = { '/': ['index.html', 'text/html; charset=utf-8'], '/fonte.woff2': ['fonte.woff2', 'font/woff2'], '/app.webmanifest': ['app.webmanifest', 'application/manifest+json'], '/icone-192.png': ['icone-192.png', 'image/png'], '/icone-512.png': ['icone-512.png', 'image/png'] };
for (const a of Object.values(ARQ)) a[2] = fs.readFileSync(path.join(AQUI, a[0]));
const servidor = http.createServer((req, res) => {
  const r = (req.url || '/').split('?')[0], a = Object.hasOwn(ARQ, r) ? ARQ[r] : null; if (!a) { res.writeHead(404); return res.end('Página não encontrada'); }
  res.writeHead(200, { 'Content-Type': a[1], 'Cache-Control': r === '/' ? 'no-cache' : 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' }); res.end(a[2]);
});

// ---------- utilidades ----------
const salas = new Map(), espera = (f, ms) => setTimeout(f, ms / SPEED);
const limpa = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const simples = (s) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
const chaveDe = (s) => { const k = simples(s); return k.length > 3 ? k.replace(/s$/, '') : k; }; // "Banana" e "bananas" contam como iguais
const serve = (texto, letra) => simples(texto).startsWith(letra.toLowerCase());
const manda = (j, m) => { if (j.ws?.readyState === 1) j.ws.send(JSON.stringify(m)); };
const ativos = (s) => [...s.jogadores.values()].filter((j) => j.ws), todos = (s, m) => { for (const j of s.jogadores.values()) manda(j, m); };
const ligadas = (s) => s.cats.filter((c) => c.on).map((c) => c.n);
const naRodada = (s) => [...s.jogadores.values()].filter((j) => j.joga);

// ---------- o que cada um vê ----------
function estado(s) {
  const base = {
    t: 'estado', fase: s.fase, dono: s.dono, rodada: s.rodada, letra: ['lobby', 'fim'].includes(s.fase) ? null : s.letra, resta: s.fim ? Math.max(0, (s.fim - Date.now()) * SPEED) : 0, total: s.duracao, parou: s.parou,
    config: s.config, cats: s.fase === 'lobby' ? s.cats : null, folha: s.fase === 'lobby' ? null : s.folha, classicas: CLASSICAS.length, motivo: s.motivo, risada: s.fase === 'fim' ? s.risada : null,
    jogadores: [...s.jogadores.values()].map((j) => ({ id: j.id, nome: j.nome, cor: j.cor, pontos: j.pontos, on: !!j.ws, joga: j.joga, cheias: ['escrita', 'parou'].includes(s.fase) ? j.resp.filter((r) => r && serve(r, s.letra)).length : 0, ganho: j.ganho, pronto: j.pronto })),
  };
  for (const j of ativos(s)) {
    const m = { ...base };
    if (s.fase === 'conferir') { const c = s.mesa[s.cat]; m.cat = s.cat; m.grupos = c.map((g, i) => ({ i, texto: g.texto, autores: g.autores, contra: g.contra.size, meu: g.contra.has(j.id), risos: g.risos.size, ri: g.risos.has(j.id), fora: g.fora, vale: vale(s, g), pode: !g.fora && j.joga && !g.autores.includes(j.id) })); m.branco = naRodada(s).filter((o) => !c.some((g) => g.autores.includes(o.id))).map((o) => o.id); }
    if (s.fase === 'placar') m.minha = s.folha.map((n, k) => { const g = s.mesa[k].find((q) => q.autores.includes(j.id)); return { n, texto: g?.texto || '', pts: g ? pontos(s, g) : 0 }; });
    manda(j, m);
  }
}
function vale(s, g) { if (g.fora) return false; const juizes = naRodada(s).filter((j) => j.ws && !g.autores.includes(j.id)).length; return !(juizes && g.contra.size > juizes / 2); }
const pontos = (s, g) => (vale(s, g) ? (g.autores.length > 1 ? PONTOS.repetida : PONTOS.unica) : 0);

// ---------- rodada ----------
function fase(s, nome, ms, depois) { clearTimeout(s.relogio); s.fase = nome; s.duracao = ms; s.fim = ms ? Date.now() + ms / SPEED : 0; for (const j of s.jogadores.values()) j.pronto = false; if (ms) s.relogio = espera(depois, ms); }
function comeca(s) { for (const j of s.jogadores.values()) j.pontos = j.ganho = 0; s.rodada = 0; s.risada = null; s.motivo = ''; s.folha = ligadas(s); rodada(s); }
function rodada(s) {
  if (ativos(s).length < 2) return termina(s, 'Sobrou só uma pessoa na sala.');
  s.rodada++; const banco = [...FACEIS, ...(s.config.dificeis ? DIFICEIS : '')]; let livres = banco.filter((l) => !s.usadas.has(l)); if (!livres.length) { s.usadas.clear(); livres = banco; }
  s.letra = livres[crypto.randomInt(livres.length)]; s.usadas.add(s.letra); s.parou = null;
  for (const j of s.jogadores.values()) { j.joga = !!j.ws; j.resp = s.folha.map(() => ''); j.ganho = 0; }
  fase(s, 'sorteio', T.sorteio, () => { fase(s, 'escrita', s.config.tempo * 1000, () => para(s, null)); estado(s); }); estado(s);
}
function para(s, j) { if (s.fase !== 'escrita') return; s.parou = j ? j.id : 'tempo'; fase(s, 'parou', T.parou, () => monta(s)); estado(s); }
function monta(s) { // junta respostas iguais; quem não começa com a letra já fica de fora
  s.mesa = s.folha.map((_, k) => { const m = new Map(); for (const j of naRodada(s)) { const r = j.resp[k]; if (!r || !simples(r)) continue; const c = chaveDe(r); if (!m.has(c)) m.set(c, { texto: r, autores: [], contra: new Set(), risos: new Set(), fora: !serve(r, s.letra) }); m.get(c).autores.push(j.id); } return [...m.values()].sort((a, b) => a.fora - b.fora || a.texto.localeCompare(b.texto, 'pt-BR')); });
  s.cat = -1; proximaCat(s);
}
function proximaCat(s) {
  do s.cat++; while (s.cat < s.folha.length && !s.mesa[s.cat].length); // ninguém respondeu: pula
  if (s.cat >= s.folha.length) return soma(s); fase(s, 'conferir', T.conferir, () => proximaCat(s)); estado(s);
}
function soma(s) {
  for (const c of s.mesa) for (const g of c) { const p = pontos(s, g); for (const id of g.autores) { const j = s.jogadores.get(id); if (j) { j.ganho += p; j.pontos += p; } } if (g.risos.size > (s.risada?.n || 0)) s.risada = { texto: g.texto, n: g.risos.size, de: g.autores.map((i) => s.jogadores.get(i)?.nome).filter(Boolean).join(' e '), cat: s.folha[s.mesa.indexOf(c)], letra: s.letra }; }
  fase(s, 'placar', T.placar, () => segue(s)); estado(s);
}
const segue = (s) => (s.rodada >= s.config.rodadas ? termina(s, '') : rodada(s));
function termina(s, motivo) { s.motivo = motivo; fase(s, 'fim', 0); estado(s); }
function confereProntos(s) { const l = ativos(s).filter((j) => j.joga); if (l.length && l.every((j) => j.pronto)) { if (s.fase === 'conferir') proximaCat(s); else if (s.fase === 'placar') segue(s); return true; } return false; }

// ---------- salas ----------
function novaSala() {
  const L = 'ABCDEFGHJKMNPQRSTUVWXYZ'; let codigo; do codigo = Array.from({ length: 4 }, () => L[crypto.randomInt(L.length)]).join(''); while (salas.has(codigo));
  const s = { codigo, jogadores: new Map(), dono: null, fase: 'lobby', rodada: 0, usadas: new Set(), folha: [], mesa: [], cat: 0, letra: 'A', fim: 0, duracao: 0, motivo: '', parou: null, risada: null, config: { tempo: 90, rodadas: 5, dificeis: false }, cats: CLASSICAS.map((n, i) => ({ n, on: i < LIGADAS })) };
  salas.set(codigo, s); return s;
}
function novaCat(s, j, nome) {
  const n = limpa(nome, 32); if (!simples(n)) return; const ja = s.cats.find((c) => simples(c.n) === simples(n)); if (ja) { if (!ja.on && ligadas(s).length < MAX_LIGADAS) ja.on = true; return; }
  if (s.cats.length >= MAX_CATS) return manda(j, { t: 'erro', texto: `Cabem até ${MAX_CATS} categorias. Tire uma para acrescentar outra.` });
  s.cats.push({ n, on: ligadas(s).length < MAX_LIGADAS, de: j.id });
}
function entra(ws, s, m) {
  let j = typeof m.chave === 'string' ? [...s.jogadores.values()].find((x) => x.chave === m.chave) : null;
  if (j) { clearTimeout(j.sai); clearTimeout(j.troca); if (j.ws) { const v = j.ws; v.jogador = null; v.send(JSON.stringify({ t: 'outraAba' })); v.close(); } j.ws = ws; }
  else {
    if (s.jogadores.size >= MAX_JOGADORES) return ws.send(JSON.stringify({ t: 'erro', sair: true, texto: `Esta sala está cheia (${MAX_JOGADORES} pessoas).` }));
    const nome = limpa(m.nome, 14) || 'Sem nome', nomes = new Set([...s.jogadores.values()].map((x) => x.nome)), cores = new Set([...s.jogadores.values()].map((x) => x.cor)); let u = nome; for (let n = 2; nomes.has(u); n++) u = `${nome} ${n}`; let cor = 0; while (cores.has(cor) && cor < 11) cor++;
    j = { id: crypto.randomBytes(4).toString('hex'), chave: crypto.randomBytes(16).toString('hex'), nome: u, cor: cores.has(cor) ? s.jogadores.size % 12 : cor, ws, pontos: 0, ganho: 0, joga: false, resp: s.folha.map(() => ''), pronto: false }; s.jogadores.set(j.id, j); s.dono ||= j.id;
  }
  ws.sala = s; ws.jogador = j; manda(j, { t: 'entrou', id: j.id, chave: j.chave, codigo: s.codigo, resp: j.resp }); estado(s);
}
function novoDono(s) { const c = ativos(s)[0]; if (c) s.dono = c.id; }
function remove(s, j) { clearTimeout(j.sai); clearTimeout(j.troca); s.jogadores.delete(j.id); if (!s.jogadores.size) { clearTimeout(s.relogio); return salas.delete(s.codigo); } if (s.dono === j.id) { novoDono(s); if (!s.jogadores.has(s.dono)) s.dono = [...s.jogadores.keys()][0]; } if (!confereProntos(s)) estado(s); }
function caiu(ws) { const j = ws.jogador, s = ws.sala; if (!j || j.ws !== ws) return; j.ws = null; j.sai = setTimeout(() => remove(s, j), 5 * 60000); if (s.dono === j.id) j.troca = setTimeout(() => { novoDono(s); estado(s); }, s.fase === 'lobby' ? 90000 : 25000); if (!confereProntos(s)) estado(s); }

function trata(ws, m) {
  if (m.t === 'oi') return;
  if (!ws.jogador) {
    if (m.t === 'criar') { if (salas.size >= MAX_SALAS) return ws.send(JSON.stringify({ t: 'erro', sair: true, texto: 'O servidor está cheio. Tente mais tarde.' })); const s = novaSala(); entra(ws, s, m); if (Array.isArray(m.cats)) { for (const c of m.cats.slice(0, 12)) { const n = s.cats.length; novaCat(s, ws.jogador, c); if (s.cats.length > n) s.cats[n].on = false; } estado(s); } return; }
    if (m.t === 'entrar') { const s = salas.get(limpa(m.codigo, 4).toUpperCase()); if (!s) return ws.send(JSON.stringify({ t: 'erro', sair: true, texto: 'Esta sala não existe mais. Confira o código ou crie outra.' })); entra(ws, s, m); }
    return;
  }
  const s = ws.sala, j = ws.jogador, dono = s.dono === j.id;
  switch (m.t) {
    case 'novaCat': if (s.fase === 'lobby') { novaCat(s, j, m.n); estado(s); } return;
    case 'cat': { const c = s.fase === 'lobby' && dono && s.cats[m.i]; if (!c) return; if (!c.on && ligadas(s).length >= MAX_LIGADAS) return manda(j, { t: 'erro', texto: `Use até ${MAX_LIGADAS} categorias por partida.` }); c.on = !c.on; return estado(s); }
    case 'tiraCat': { const c = s.fase === 'lobby' && s.cats[m.i]; if (!c || m.i < CLASSICAS.length || !(dono || c.de === j.id) || c.n !== m.n) return; s.cats.splice(m.i, 1); return estado(s); }
    case 'config': if (dono && s.fase === 'lobby') { const c = m.c || {}; if ([60, 90, 120, 180].includes(c.tempo)) s.config.tempo = c.tempo; if ([3, 5, 8, 10].includes(c.rodadas)) s.config.rodadas = c.rodadas; if (typeof c.dificeis === 'boolean') s.config.dificeis = c.dificeis; estado(s); } return;
    case 'comecar': if (!dono || !['lobby', 'fim'].includes(s.fase)) return; if (ativos(s).length < 2) return manda(j, { t: 'erro', texto: 'Convide pelo menos mais uma pessoa.' }); if (ligadas(s).length < 3) return manda(j, { t: 'erro', texto: 'Escolha pelo menos 3 categorias.' }); return comeca(s);
    case 'lobby': if (dono && s.fase === 'fim') { s.fase = 'lobby'; estado(s); } return;
    case 'resp': { // rascunho; ainda aceito enquanto a placa de STOP está na tela
      if (!j.joga || !['escrita', 'parou'].includes(s.fase) || m.rodada !== s.rodada || !Array.isArray(m.r)) return; const n = () => j.resp.filter((r) => r && serve(r, s.letra)).length, a = n(); j.resp = s.folha.map((_, k) => limpa(m.r[k], 40)); if (s.fase === 'escrita' && n() !== a) estado(s); return;
    }
    case 'stop': if (s.fase === 'escrita' && j.joga) { if (j.resp.some((r) => !r || !serve(r, s.letra))) return manda(j, { t: 'erro', texto: `Preencha tudo com palavras que começam com ${s.letra}.` }); para(s, j); } return;
    case 'voto': case 'riso': { const g = s.fase === 'conferir' && m.cat === s.cat && s.mesa[s.cat][m.i]; if (!g || !j.joga || g.autores.includes(j.id) || g.fora && m.t === 'voto') return; const c = m.t === 'voto' ? g.contra : g.risos; c.has(j.id) ? c.delete(j.id) : c.add(j.id); return estado(s); }
    case 'pronto': if (['conferir', 'placar'].includes(s.fase) && (s.fase !== 'conferir' || m.cat === s.cat)) { j.pronto = true; if (!confereProntos(s)) estado(s); } return;
    case 'avancar': if (dono) { if (s.fase === 'conferir' && m.cat === s.cat) proximaCat(s); else if (s.fase === 'placar') segue(s); } return;
    case 'tirar': { const a = s.jogadores.get(m.id); if (!dono || !a || a === j) return; const w = a.ws; a.ws = null; if (w) { w.jogador = null; w.send(JSON.stringify({ t: 'erro', sair: true, texto: 'Quem comanda a sala tirou você.' })); w.close(); } return remove(s, a); }
    case 'sair': j.ws = null; ws.jogador = null; remove(s, j); return ws.close();
  }
}
const wss = new WebSocketServer({ server: servidor, maxPayload: 8192 });
wss.on('connection', (ws) => {
  ws.vivo = true; ws.cota = 60; ws.ult = Date.now(); ws.on('pong', () => { ws.vivo = true; }); ws.on('error', () => {}); ws.on('close', () => caiu(ws));
  ws.on('message', (d) => { const a = Date.now(); ws.cota = Math.min(60, ws.cota + (a - ws.ult) * .02); ws.ult = a; if (ws.cota < 1) return; ws.cota--; let m; try { m = JSON.parse(d); } catch { return; } if (!m || typeof m !== 'object') return; try { trata(ws, m); } catch (e) { console.error('Erro ao tratar mensagem:', e); } });
});
setInterval(() => { for (const ws of wss.clients) { if (!ws.vivo) { ws.terminate(); continue; } ws.vivo = false; ws.ping(); } }, 20000);
servidor.listen(PORT, '0.0.0.0', () => { console.log(`Adedanha no ar: http://localhost:${PORT}`); for (const r of Object.values(os.networkInterfaces()).flat()) if (r?.family === 'IPv4' && !r.internal) console.log(`No mesmo Wi-Fi, abra no celular: http://${r.address}:${PORT}`); });
