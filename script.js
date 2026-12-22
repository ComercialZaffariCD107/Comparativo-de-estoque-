// =====================================
// VARIÁVEIS GLOBAIS
// =====================================

let dadosPosicoes = [];
let dadosDiferenca = [];
let dadosValores = [];
let resultado = [];
// Filtro Excel exclusivo do Comparativo, separado do Inventário Cíclico.
let compFiltroSkuExcel = null;
let compNomeFiltroExcel = "";
let compExcelEstado = "inativo";
let compExcelLeitura = 0;
let compComparativoProcessado = false;


// Mapa SKU -> forma de abastecimento (opcional, arquivo
// "Forma de Abastecimento"). Mesma leitura/regra do
// Inventário Cíclico (icNormalizarFormaAbast em inventario.js):
//   Interno CD     = Inversa
//   Compra Entrega = Depósito
let mapaFormaAbast = null;

// devolve o registro {tipo, rotulo, regra} do SKU ou null
function obterFormaAbast(sku){

    if(!mapaFormaAbast || !sku) return null;

    return mapaFormaAbast.get(icChaveSku(sku)) || null;

}

// etiqueta HTML pra colocar antes da descrição.
// classeBase: "ic-abast-tag ic-abast-" na tela,
//             "abast abast-" nas janelas de impressão
function etiquetaFormaAbast(sku, classeBase = "ic-abast-tag ic-abast-"){

    const reg = obterFormaAbast(sku);

    if(!reg) return "";

    const texto = reg.regra
    ? `${reg.rotulo} · ${reg.regra}`
    : reg.rotulo;

    return `<span class="${classeBase}${reg.tipo}">${texto}</span> `;

}

// atualiza o texto do upload com a contagem de cada tipo
function atualizarNomeFormaAbast(nomeArquivo, prefixo = ""){

    const el = document.getElementById("nomeFormaAbast");

    if(!el || !mapaFormaAbast) return;

    let internos = 0;
    let compras = 0;

    mapaFormaAbast.forEach(r=>{

        if(r.tipo === "interno") internos++;
        else if(r.tipo === "compra") compras++;

    });

    el.innerText =
    `${prefixo}${nomeArquivo} · ${internos.toLocaleString("pt-BR")} Interno CD · ${compras.toLocaleString("pt-BR")} Compra Entrega`;

}

// =====================================
// ALTERNÂNCIA DE VIEWS (abas internas)
// — mesmo HTML/console, múltiplos
// relatórios. Hoje: Comparativo de
// Estoque e Inventário Cíclico. Feito
// pra crescer: qualquer nova view só
// precisa de um botão [data-view] na
// nav e uma <div id="view-NOME">.
// =====================================

const VIEW_STORAGE_KEY = "cd107-comparativo-view-ativa";

function trocarView(view){

    document
    .querySelectorAll(".view-secao")
    .forEach(secao=>{

        secao.style.display =
        (secao.id === `view-${view}`)
        ? "block"
        : "none";

    });

    document
    .querySelectorAll(".nav-view-btn")
    .forEach(btn=>{

        btn.classList.toggle(
            "ativo",
            btn.dataset.view === view
        );
        if(btn.dataset.view === view) btn.setAttribute("aria-current", "page");
        else btn.removeAttribute("aria-current");

    });

    try{
        localStorage.setItem(VIEW_STORAGE_KEY, view);
    }
    catch(erro){
        // localStorage indisponível (modo privado etc.) — sem problema, só não persiste
    }

}

(function inicializarViewAtiva(){

    let viewSalva = "comparativo";

    try{

        viewSalva =
        localStorage.getItem(VIEW_STORAGE_KEY) ||
        "comparativo";

    }
    catch(erro){
        // ignora
    }

    if(document.getElementById(`view-${viewSalva}`)){

        trocarView(viewSalva);

    }

})();

// =====================================
// CONFIGURAÇÃO DE PAVILHÕES
// =====================================
// Mesma referência oficial usada no Gerador de Abastecimento PCP
// (Perecível.txt, Pavilhão_1.txt, Pavilhão_2.txt, Pavilhão_3.txt).
// O pavilhão de cada SKU é definido pela Rua (CODRUA) da posição
// de apanha.

const PAVILHOES = [

    {
        nome:"Perecível",
        ruas:[
            [26,27],
            [29,31],
        ],
    },
    {
        nome:"Pavilhão 1",
        ruas:[
            [3,14],
            [21,24],
            [51,65],
        ],
    },
    {
        nome:"Pavilhão 2",
        ruas:[
            [71,106],
        ],
    },
    {
        nome:"Pavilhão 3",
        ruas:[
            [311,317],
        ],
    },

];

// =====================================
// DEPÓSITOS
// =====================================
// O depósito de cada posição vem da Posição de Endereços
// (coluna detectada a cada processamento). A lista de
// depósitos e as ruas de cada um saem do próprio arquivo:
// depósito novo aparece sozinho no filtro.

// Nome amigável (opcional) de cada depósito.
const NOMES_DEPOSITO = {
    "4": "Perecível"
};

// Depósitos que NÃO seguem os intervalos de rua de
// PAVILHOES (têm numeração própria). As posições deles
// ficam sem pavilhão, e o filtro de Pavilhão não as esconde.
const DEPOSITOS_SEM_PAVILHAO = ["4"];

function nomeDeposito(codigo){

    if(!codigo) return "Sem depósito informado";

    const nome = NOMES_DEPOSITO[codigo];

    return nome
    ? `Depósito ${codigo} · ${nome}`
    : `Depósito ${codigo}`;

}

// Coluna de depósito da Posição de Endereços. null =
// arquivo sem depósito (tudo cai em "Sem depósito informado").
let colDepositoPosicoes = null;

const CANDIDATOS_DEPOSITO = [
    "coddeposito","nrodeposito","seqdeposito","deposito","depósito","cod_deposito","nro_deposito"
];

function lerDepositoPosicao(p){

    if(!colDepositoPosicoes || !p) return "";

    return String(p[colDepositoPosicoes] ?? "")
    .trim()
    .replace(/^0+(?=\d)/, "");

}

function depositoTemPavilhao(deposito){

    return !DEPOSITOS_SEM_PAVILHAO.includes(deposito);

}

// Pavilhão de UMA posição: só para depósitos que seguem
// os intervalos de PAVILHOES. Depósito 4 → sem pavilhão (null).
function obterPavilhaoPosicao(p){

    if(!p) return "Sem Pavilhão";

    if(!depositoTemPavilhao(lerDepositoPosicao(p))) return null;

    return obterPavilhao(p.CODRUA);

}

// Chave do filtro de rua: "DEPÓSITO|RUA" — a mesma numeração
// de rua em depósitos diferentes não se mistura. Antes de
// processar, o depósito é "?" (lista fixa).
function chaveRuaFiltro(deposito, rua){

    return `${deposito}|${extrairRua(String(rua ?? ""))}`;

}

// Ruas reais por depósito → pavilhão, montadas da Posição de
// Endereços a cada processamento:
// Map(deposito → Map(pavilhao|null → Set(rua))).
// null = ainda não processou (usa a lista fixa de PAVILHOES).
let ruasPorDepositoPosicoes = null;

// =====================================
// FILTRO DE DEPÓSITO
// =====================================

function popularFiltroDeposito(){

    const opcoes =
    document.getElementById("filtroDepositoOpcoes");

    if(!opcoes) return;

    if(!ruasPorDepositoPosicoes){

        opcoes.innerHTML =
        `<p class="ic-aviso-vazio">Processe os arquivos para listar os depósitos.</p>`;

        atualizarLabelDeposito();

        return;

    }

    const itensAntes =
    Array.from(document.querySelectorAll(".filtroDepositoItem"));

    const marcadosAntes =
    new Set(itensAntes.filter(c=> c.checked).map(c=> c.value));

    const estavamTodos =
    !itensAntes.length || marcadosAntes.size === itensAntes.length;

    const depositos =
    Array.from(ruasPorDepositoPosicoes.keys())
    .sort((a,b)=>
        (a === "") - (b === "") ||
        a.localeCompare(b, "pt-BR", {numeric:true})
    );

    let html = `
    <label class="filtro-pavilhao-item filtro-pavilhao-todos">
        <input
            type="checkbox"
            id="filtroDepositoTodos"
            onchange="alternarTodosDepositos(this)">
        Todos os Depósitos
    </label>
    <div class="filtro-pavilhao-separador"></div>
    `;

    depositos.forEach(codigo=>{

        const marcado =
        estavamTodos || marcadosAntes.has(codigo);

        html += `
        <label class="filtro-pavilhao-item">
            <input
                type="checkbox"
                class="filtroDepositoItem"
                value="${codigo}"
                ${marcado ? "checked" : ""}
                onchange="atualizarSelecaoDepositos()">
            ${nomeDeposito(codigo)}
        </label>
        `;

    });

    opcoes.innerHTML = html;

    sincronizarTodosDeposito();
    atualizarLabelDeposito();

}

function toggleDepositoDropdown(){

    const opcoes =
    document.getElementById("filtroDepositoOpcoes");

    if(!opcoes) return;

    opcoes.style.display =
    opcoes.style.display === "none"
    ? "block"
    : "none";

}

document.addEventListener("click", function(e){

    const container =
    document.getElementById("filtroDepositoMulti");

    const opcoes =
    document.getElementById("filtroDepositoOpcoes");

    if(container && opcoes && !container.contains(e.target)){

        opcoes.style.display = "none";

    }

});

function alternarTodosDepositos(chkTodos){

    document
    .querySelectorAll(".filtroDepositoItem")
    .forEach(chk=>{

        chk.checked = chkTodos.checked;

    });

    aoMudarDeposito();

}

function atualizarSelecaoDepositos(){

    sincronizarTodosDeposito();
    aoMudarDeposito();

}

function sincronizarTodosDeposito(){

    const chkTodos =
    document.getElementById("filtroDepositoTodos");

    if(!chkTodos) return;

    chkTodos.checked =
    Array.from(document.querySelectorAll(".filtroDepositoItem"))
    .every(chk => chk.checked);

}

// O rótulo muda na hora; a lista de ruas e os cards são
// refeitos logo depois, num passo só (marcar vários depósitos
// em sequência não trava a tela).
let timerDeposito = null;

function aoMudarDeposito(){

    atualizarLabelDeposito();

    clearTimeout(timerDeposito);

    timerDeposito = setTimeout(()=>{

        popularFiltroRua();

        if(typeof aplicarFiltros === "function"){

            aplicarFiltros();

        }

    }, 80);

}

function atualizarLabelDeposito(){

    const label =
    document.getElementById("filtroDepositoLabel");

    if(!label) return;

    const itens =
    Array.from(document.querySelectorAll(".filtroDepositoItem"));

    if(!itens.length){

        label.innerText = "Todos os Depósitos";

        return;

    }

    const marcados =
    itens.filter(chk => chk.checked);

    if(marcados.length === 0){

        label.innerText = "Nenhum Depósito";

    }
    else if(marcados.length === itens.length){

        label.innerText = "Todos os Depósitos";

    }
    else if(marcados.length === 1){

        label.innerText = nomeDeposito(marcados[0].value);

    }
    else{

        label.innerText =
        "Depósitos " + marcados.map(chk => chk.value || "—").join(", ");

    }

}

// null = sem filtro (todos marcados ou ainda não processou);
// Set = depósitos marcados (vazio = nenhum passa).
function obterDepositosFiltroAtual(){

    const itens =
    Array.from(document.querySelectorAll(".filtroDepositoItem"));

    if(!itens.length) return null;

    const marcados =
    itens.filter(chk => chk.checked);

    if(marcados.length === itens.length) return null;

    return new Set(marcados.map(chk => chk.value));

}

function obterPavilhao(rua){

    const r = Number(rua) || 0;

    const encontrado =
    PAVILHOES.find(p =>
        p.ruas.some(([ruaInicio, ruaFim]) =>
            r >= ruaInicio &&
            r <= ruaFim
        )
    );

    return encontrado
    ? encontrado.nome
    : "Sem Pavilhão";

}

function popularFiltroPavilhao(){

    const opcoes =
    document.getElementById("filtroPavilhaoOpcoes");

    if(!opcoes) return;

    const nomes =
    PAVILHOES
    .map(p => p.nome)
    .concat(["Sem Pavilhão"]);

    let html = `
    <label class="filtro-pavilhao-item filtro-pavilhao-todos">
        <input
            type="checkbox"
            id="filtroPavilhaoTodos"
            checked
            onchange="alternarTodosPavilhoes(this)">
        Todos Pavilhões
    </label>
    <div class="filtro-pavilhao-separador"></div>
    `;

    nomes.forEach(nome=>{

        html += `
        <label class="filtro-pavilhao-item">
            <input
                type="checkbox"
                class="filtroPavilhaoItem"
                value="${nome}"
                checked
                onchange="atualizarSelecaoPavilhoes()">
            ${nome}
        </label>
        `;

    });

    opcoes.innerHTML = html;

    atualizarLabelPavilhao();

}

function togglePavilhaoDropdown(){

    const opcoes =
    document.getElementById("filtroPavilhaoOpcoes");

    if(!opcoes) return;

    opcoes.style.display =
    opcoes.style.display === "none"
    ? "block"
    : "none";

}

document.addEventListener("click", function(e){

    const container =
    document.getElementById("filtroPavilhaoMulti");

    const opcoes =
    document.getElementById("filtroPavilhaoOpcoes");

    if(container && opcoes && !container.contains(e.target)){

        opcoes.style.display = "none";

    }

    const containerRua =
    document.getElementById("filtroRuaMulti");

    const opcoesRua =
    document.getElementById("filtroRuaOpcoes");

    if(containerRua && opcoesRua && !containerRua.contains(e.target)){

        opcoesRua.style.display = "none";

    }

    const containerSku =
    document.getElementById("filtroSkuMulti");

    const opcoesSku =
    document.getElementById("filtroSkuOpcoes");

    if(containerSku && opcoesSku && !containerSku.contains(e.target)){

        opcoesSku.style.display = "none";

    }

});

function alternarTodosPavilhoes(chkTodos){

    document
    .querySelectorAll(".filtroPavilhaoItem")
    .forEach(chk=>{

        chk.checked = chkTodos.checked;

    });

    atualizarLabelPavilhao();

    popularFiltroRua();

    if(typeof aplicarFiltros === "function"){

        aplicarFiltros();

    }

}

function atualizarSelecaoPavilhoes(){

    const itens =
    document.querySelectorAll(".filtroPavilhaoItem");

    const chkTodos =
    document.getElementById("filtroPavilhaoTodos");

    const todosMarcados =
    Array.from(itens)
    .every(chk => chk.checked);

    if(chkTodos){

        chkTodos.checked = todosMarcados;

    }

    atualizarLabelPavilhao();

    popularFiltroRua();

    if(typeof aplicarFiltros === "function"){

        aplicarFiltros();

    }

}

function atualizarLabelPavilhao(){

    const label =
    document.getElementById("filtroPavilhaoLabel");

    if(!label) return;

    const itens =
    Array.from(
        document.querySelectorAll(".filtroPavilhaoItem")
    );

    const marcados =
    itens.filter(chk => chk.checked);

    if(marcados.length === 0){

        label.innerText = "Nenhum Pavilhão";

    }
    else if(marcados.length === itens.length){

        label.innerText = "Todos Pavilhões";

    }
    else{

        label.innerText =
        marcados
        .map(chk => chk.value)
        .join(", ");

    }

}

// Array vazio = todos marcados = sem filtro (mesmo
// comportamento de antes de existir o filtro de pavilhão).
function obterPavilhoesFiltroAtual(){

    const itens =
    Array.from(
        document.querySelectorAll(".filtroPavilhaoItem")
    );

    if(!itens.length){

        return [];

    }

    const marcados =
    itens.filter(chk => chk.checked);

    if(marcados.length === itens.length){

        return [];

    }

    return marcados.map(chk => chk.value);

}

// =====================================
// FILTRO DE RUA (mesmo padrão do
// filtro de pavilhão, com checkboxes
// agrupados por pavilhão)
// =====================================

function toggleRuaDropdown(){

    const opcoes =
    document.getElementById("filtroRuaOpcoes");

    if(!opcoes) return;

    opcoes.style.display =
    opcoes.style.display === "none"
    ? "block"
    : "none";

}

function alternarTodasRuas(chkTodos){

    document
    .querySelectorAll(".filtroRuaItem")
    .forEach(chk=>{

        chk.checked = chkTodos.checked;

    });

    atualizarLabelRua();

    if(typeof aplicarFiltros === "function"){

        aplicarFiltros();

    }

}

function atualizarSelecaoRuas(){

    const itens =
    document.querySelectorAll(".filtroRuaItem");

    const chkTodos =
    document.getElementById("filtroRuaTodos");

    const todosMarcados =
    Array.from(itens)
    .every(chk => chk.checked);

    if(chkTodos){

        chkTodos.checked = todosMarcados;

    }

    atualizarLabelRua();

    if(typeof aplicarFiltros === "function"){

        aplicarFiltros();

    }

}

function atualizarLabelRua(){

    const label =
    document.getElementById("filtroRuaLabel");

    if(!label) return;

    const itens =
    Array.from(
        document.querySelectorAll(".filtroRuaItem")
    );

    const marcados =
    itens.filter(chk => chk.checked);

    if(marcados.length === 0){

        label.innerText = "Nenhuma Rua";

    }
    else if(marcados.length === itens.length){

        label.innerText = "Todas as Ruas";

    }
    else if(marcados.length <= 3){

        label.innerText =
        marcados
        .map(chk => `Rua ${chk.dataset.rua}`)
        .join(", ");

    }
    else{

        label.innerText =
        `${marcados.length} ruas selecionadas`;

    }

}

// Array vazio = todas marcadas = sem filtro (mesmo
// comportamento do filtro de pavilhão).
function obterRuasFiltroAtual(){

    const itens =
    Array.from(
        document.querySelectorAll(".filtroRuaItem")
    );

    if(!itens.length){

        return [];

    }

    const marcados =
    itens.filter(chk => chk.checked);

    if(marcados.length === itens.length){

        return [];

    }

    // chaves "PAVILHÃO|RUA" (ver chaveRuaFiltro)
    return marcados.map(chk => chk.value);

}

// Ruas marcadas só pra exibir (relatório / filtros ativos)
function obterRotulosRuasFiltroAtual(){

    const itens =
    Array.from(document.querySelectorAll(".filtroRuaItem"));

    const marcados =
    itens.filter(chk => chk.checked);

    if(!itens.length || marcados.length === itens.length) return [];

    const variosDepositos =
    new Set(itens.map(chk => chk.dataset.deposito)).size > 1;

    return marcados.map(chk =>
        variosDepositos && chk.dataset.deposito && chk.dataset.deposito !== "?"
        ? `${chk.dataset.rua} (Dep. ${chk.dataset.deposito})`
        : chk.dataset.rua
    );

}

popularFiltroPavilhao();
popularFiltroRua();

// =====================================
// INICIALIZAÇÃO — NOME DOS ARQUIVOS
// =====================================

document
.getElementById("arquivoPosicoes")
?.addEventListener("change", function(){

    const arquivo = this.files[0];

    document
    .getElementById("nomePosicoes")
    .innerText =
    arquivo
    ? arquivo.name
    : "Nenhum arquivo selecionado";

});

document
.getElementById("arquivoDiferenca")
?.addEventListener("change", function(){

    const arquivo = this.files[0];

    document
    .getElementById("nomeDiferenca")
    .innerText =
    arquivo
    ? arquivo.name
    : "Nenhum arquivo selecionado";

});

document
.getElementById("arquivoFormaAbast")
?.addEventListener("change", function(){

    const arquivo = this.files[0];

    document
    .getElementById("nomeFormaAbast")
    .innerText =
    arquivo
    ? arquivo.name
    : "Nenhum arquivo selecionado";

});

// =====================================
// LOADING
// =====================================

function mostrarLoading(){

    document
    .getElementById("loading")
    .style.display = "flex";

}

function ocultarLoading(){

    document
    .getElementById("loading")
    .style.display = "none";

}

// =====================================
// PROCESSAMENTO PRINCIPAL
// =====================================

async function processar(){

    try{

        mostrarLoading();

        const arquivoPosicoes =
        document
        .getElementById("arquivoPosicoes")
        .files[0];

        const arquivoDiferenca =
        document
        .getElementById("arquivoDiferenca")
        .files[0];

        if(
            !arquivoPosicoes ||
            !arquivoDiferenca
        ){

            alert(
                "Selecione ao menos os arquivos de Posição de Endereços e Diferença de Estoque."
            );

            ocultarLoading();

            return;

        }

        dadosPosicoes =
        await lerTXT(arquivoPosicoes);

        dadosDiferenca =
        await lerTXT(arquivoDiferenca);

        // Forma de Abastecimento: a MESMA consulta traz a
        // forma (Interno CD / Compra Entrega) e o custo bruto
        // unitário. Lê uma vez só e alimenta as duas coisas.
        const arquivoFormaAbast =
        document
        .getElementById("arquivoFormaAbast")
        ?.files[0];

        if(arquivoFormaAbast){

            const linhasForma =
            await lerTXT(arquivoFormaAbast);

            dadosValores = linhasForma;

            mapaFormaAbast =
            icNormalizarFormaAbast(linhasForma);

            atualizarNomeFormaAbast(arquivoFormaAbast.name);

        }
        else{

            dadosValores = [];

            mapaFormaAbast = null;

        }

        console.log(
            "Posições carregadas:",
            dadosPosicoes.length,
            Object.keys(dadosPosicoes[0] || {})
        );

        console.log(
            "Diferença carregada:",
            dadosDiferenca.length,
            Object.keys(dadosDiferenca[0] || {})
        );

        console.log(
            "Valores (via Forma de Abastecimento):",
            dadosValores.length,
            Object.keys(dadosValores[0] || {})
        );

        gerarComparativo();

        ocultarLoading();

    }

    catch(erro){

        console.error(erro);

        ocultarLoading();

        alert(
            "Erro ao processar arquivos:\n\n" +
            erro.message +
            "\n\n(detalhe técnico no console, F12)"
        );

    }

}

// =====================================
// LEITURA TXT/CSV (mesmo padrão do
// Gerador de Abastecimento — arquivos
// exportados nesse formato costumam
// vir em ISO-8859-1, com acentos)
// =====================================

function lerTXT(arquivo){

    return new Promise((resolve,reject)=>{

        Papa.parse(
            arquivo,
            {

                header:true,

                delimiter:";",

                skipEmptyLines:true,

                encoding:"ISO-8859-1",

                complete:r=>{

                    resolve(r.data);

                },

                error:erro=>{

                    reject(erro);

                }

            }

        );

    });

}

// =====================================
// HELPERS
// =====================================

function normalizarCodigo(valor){

    return String(valor ?? "")
    .replace(",00","")
    .replace(".00","")
    .trim();

}

// converte número em formato PT-BR
// ("1.234,56" ou "7,4200") pra Number.
// retorna null se não der pra converter

function parseNumeroPtBR(valor){

    if(valor === null || valor === undefined){

        return null;

    }

    const limpo = String(valor).trim();

    if(limpo === ""){

        return null;

    }

    const normalizado =
    limpo
    .replace(/\./g,"")
    .replace(",",".");

    const numero = Number(normalizado);

    return isNaN(numero) ? null : numero;

}

// tenta achar, num objeto de dados, a
// coluna certa a partir de uma lista de
// nomes possíveis (evita quebrar se o
// arquivo vier com cabeçalho levemente
// diferente no futuro)

// coluna de custo no arquivo Forma de Abastecimento
// (do mais específico pro mais genérico)
const CANDIDATOS_CUSTO_UNITARIO = [
    "cto bruto unitário","custo bruto unitário",
    "cto bruto unitario","custo bruto unitario",
    "cto bruto","custo bruto",
    "custo unitário","custo unitario",
    "valor unitário","valor unitario"
];

function detectarColuna(objeto, candidatos){

    if(!objeto){

        return null;

    }

    const chaves = Object.keys(objeto);

    for(const candidato of candidatos){

        const exato =
        chaves.find(
            k => k.toLowerCase().trim() === candidato.toLowerCase()
        );

        if(exato){

            return exato;

        }

    }

    for(const candidato of candidatos){

        const parcial =
        chaves.find(
            k => k.toLowerCase().includes(candidato.toLowerCase())
        );

        if(parcial){

            return parcial;

        }

    }

    return null;

}

// =====================================
// SEQENDEREÇO
// Vem do mesmo arquivo de Posição de Endereços
// (nenhuma consulta nova). Cabeçalho pode vir
// como SEQENDERECO / SEQENDEREÇO / SEQEND.
// Reaproveitado também pelo Inventário Cíclico.
// =====================================

const CANDIDATOS_SEQENDERECO =
["seqendereco","seqendereço","seqend","seq_endereco","seq_end"];

// cabeçalho comparável: sem acento, sem espaço/pontuação e
// tolerante a arquivo UTF-8 lido como ISO-8859-1
// ("SEQ ENDEREÇO", "Seq. Endereço", "SEQENDEREÃ‡O" -> "seqendere...")
function normalizarCabecalho(nome){

    return String(nome ?? "")
    .replace(/^\uFEFF/, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

}

function detectarColunaSeqEndereco(linhas){

    let coluna =
    detectarColuna(linhas?.[0], CANDIDATOS_SEQENDERECO);

    if(!coluna && linhas?.[0]){

        coluna =
        Object.keys(linhas[0])
        .find(k => normalizarCabecalho(k).startsWith("seqend")) || null;

    }

    if(!coluna && linhas?.length){

        console.warn(
            "Coluna SEQENDEREÇO não encontrada na Posição de Endereços. Colunas disponíveis:",
            Object.keys(linhas[0])
        );

    }

    return coluna;

}

// chave comparável de endereço RUA.PREDIO.APTO.SALA
// (sem espaços e sem zeros à esquerda em cada parte,
// pra "072.01.21.1" bater com "72.1.21.1")
function chaveEndereco(rua, predio, apto, sala){

    return [rua, predio, apto, sala]
    .map(v=> String(v ?? "").trim().replace(/^0+(?=\d)/, ""))
    .join(".");

}

// Mapa "RUA.PREDIO.APTO.SALA" -> SEQENDEREÇO a partir
// das linhas cruas da Posição de Endereços (lerTXT).
// Retorna null se não houver dados ou coluna.
function montarMapaSeqEndereco(linhas){

    if(!linhas?.length) return null;

    const colSeq = detectarColunaSeqEndereco(linhas);

    if(!colSeq) return null;

    const mapa = new Map();

    linhas.forEach(p=>{

        const seq = normalizarCodigo(p[colSeq]);

        if(!seq) return;

        const chave =
        chaveEndereco(p.CODRUA, p.NROPREDIO, p.NROAPARTAMENTO, p.NROSALA);

        if(!mapa.has(chave)){

            mapa.set(chave, seq);

        }

    });

    return mapa;

}

// trecho de HTML "SEQENDEREÇO 417128" pra impressão/tela
function htmlSeqEndereco(seq){

    return seq
    ? ` <span class="seq-end">SEQENDEREÇO ${seq}</span>`
    : "";

}

// =====================================
// GERAR COMPARATIVO
// =====================================

function gerarComparativo(){

    resultado = [];

    if(!dadosDiferenca.length){

        alert(
            "O arquivo de diferença de estoque está vazio."
        );

        return;

    }

    const colSku =
    detectarColuna(
        dadosDiferenca[0],
        ["seqproduto","codigo","código","sku","cod"]
    );

    const colDescricao =
    detectarColuna(
        dadosDiferenca[0],
        ["desccompleta","descricao","descrição","produto"]
    );

    const colDiferenca =
    detectarColuna(
        dadosDiferenca[0],
        ["dif_estoque","diferenca","diferença"]
    );

    const colStatus =
    detectarColuna(
        dadosDiferenca[0],
        ["status"]
    );

    if(!colSku){

        alert(
            "Não consegui identificar a coluna do código do produto no arquivo de diferença. Abra o console (F12) e me mande os nomes das colunas que aparecem lá."
        );

        console.log(
            "Colunas disponíveis:",
            Object.keys(dadosDiferenca[0])
        );

        return;

    }

    // =====================================
    // MAPAS DE APANHA E PULMÃO
    // (uma única passada pelas posições,
    // sem laço aninhado — arquivo pode
    // ter centenas de milhares de linhas)
    // =====================================

    // =====================================
    // MAPA DE VALOR POR UNIDADE
    // (vem do próprio arquivo Forma de Abastecimento:
    // Código Produto -> Cto Bruto Unitário)
    // =====================================

    const colCodigoValor =
    detectarColuna(
        dadosValores[0],
        ["código produto","codigo produto","código","codigo"]
    );

    const colValorUnitario =
    detectarColuna(
        dadosValores[0],
        CANDIDATOS_CUSTO_UNITARIO
    );

    const mapaValores = Object.create(null);

    if(colCodigoValor && colValorUnitario){

        dadosValores.forEach(v=>{

            const codigo =
            icChaveSku(normalizarCodigo(v[colCodigoValor]));

            if(!codigo){

                return;

            }

            const valor =
            parseNumeroPtBR(v[colValorUnitario]);

            // a consulta pode repetir o SKU (uma linha por
            // forma/loja); fica com o primeiro valor válido
            if(valor !== null && !(codigo in mapaValores)){

                mapaValores[codigo] = valor;

            }

        });

    }
    else if(dadosValores.length){

        console.log(
            "Não encontrei a coluna de custo bruto unitário no arquivo Forma de Abastecimento. Colunas disponíveis:",
            Object.keys(dadosValores[0])
        );

        const elNome = document.getElementById("nomeFormaAbast");

        if(elNome && !elNome.innerText.includes("sem custo")){

            elNome.innerText += " · ⚠ sem custo bruto (veja F12)";

        }

    }

    const mapaApanhas = Object.create(null);

    const mapaPulmoes = Object.create(null);

    // Depósito — mesma Posição de Endereços
    colDepositoPosicoes =
    detectarColuna(dadosPosicoes[0], CANDIDATOS_DEPOSITO);

    if(!colDepositoPosicoes && dadosPosicoes.length){

        console.warn(
            "Posição de Endereços sem coluna de depósito — o filtro de Depósito fica só com \"Sem depósito informado\". Colunas disponíveis:",
            Object.keys(dadosPosicoes[0])
        );

    }

    // ruas reais de cada depósito → pavilhão (apanha + pulmão)
    ruasPorDepositoPosicoes = new Map();

    dadosPosicoes.forEach(p=>{

        const rua = String(p.CODRUA ?? "").trim();

        if(!rua) return;

        const dep = lerDepositoPosicao(p);

        const pav = obterPavilhaoPosicao(p);

        if(!ruasPorDepositoPosicoes.has(dep)){

            ruasPorDepositoPosicoes.set(dep, new Map());

        }

        const porPav = ruasPorDepositoPosicoes.get(dep);

        if(!porPav.has(pav)) porPav.set(pav, new Set());

        porPav.get(pav).add(extrairRua(rua));

    });

    // SEQENDEREÇO: mesma Posição de Endereços,
    // só mais uma coluna lida
    const colSeqEndereco =
    detectarColunaSeqEndereco(dadosPosicoes);

    const lerSeqEndereco = p =>
    colSeqEndereco ? normalizarCodigo(p?.[colSeqEndereco]) : "";

    // DTVALIDADE: mesma Posição de Endereços (null = sem coluna,
    // e a impressão sai sem validade)
    const colValidade =
    icDetectarColunaValidade(dadosPosicoes);

    if(!colValidade && dadosPosicoes.length){

        console.warn(
            "Coluna DTVALIDADE não encontrada na Posição de Endereços — o relatório de contagem sai sem validade."
        );

    }

    const lerValidade = p =>
    colValidade && p ? icParseDataValidade(p[colValidade]) : null;

    dadosPosicoes.forEach(p=>{

        const codigo =
        normalizarCodigo(p.CODIGO);

        if(!codigo){

            return;

        }

        const especie =
        String(p.ESPECIE_END || "")
        .toUpperCase()
        .trim();

        if(

            especie.includes("APANHA") &&
            !mapaApanhas[codigo]

        ){

            mapaApanhas[codigo] = p;

        }

        if(especie.includes("PULM")){

            if(!mapaPulmoes[codigo]){

                mapaPulmoes[codigo] = [];

            }

            mapaPulmoes[codigo].push(p);

        }

    });

    // =====================================
    // SÓ OS ITENS QUE APARECEM NA
    // SEGUNDA PLANILHA (diferença estoque)
    // =====================================

    const vistos = new Set();

    dadosDiferenca.forEach(linha=>{

        const sku =
        normalizarCodigo(linha[colSku]);

        if(!sku || vistos.has(sku)){

            return;

        }

        vistos.add(sku);

        const posicaoApanha =
        mapaApanhas[sku];

        const enderecoApanha =
        posicaoApanha
        ? `${posicaoApanha.CODRUA}.${posicaoApanha.NROPREDIO}.${posicaoApanha.NROAPARTAMENTO}.${posicaoApanha.NROSALA}`
        : null;

        // quantidade que o sistema (CD Locus) informa
        // para o endereço de apanha — mesma origem/coluna
        // usada nos pulmões (QTD_END). Sem posição de
        // apanha ou sem essa coluna, fica 0.

        const quantidadeApanha =
        Number(posicaoApanha?.QTD_END || 0);

        const seqEnderecoApanha =
        posicaoApanha ? lerSeqEndereco(posicaoApanha) : "";

        const validadeApanha =
        lerValidade(posicaoApanha);

        const pulmoesBrutos =
        mapaPulmoes[sku] || [];

        const pulmoes =
        pulmoesBrutos.map(p=>({

            endereco:
            `${p.CODRUA}.${p.NROPREDIO}.${p.NROAPARTAMENTO}.${p.NROSALA}`,

            deposito:
            lerDepositoPosicao(p),

            pavilhao:
            obterPavilhaoPosicao(p),

            quantidade:
            Number(p.QTD_END || 0),

            embalagem:
            Number(p.EMBALAGEM || 0),

            seqEndereco:
            lerSeqEndereco(p),

            validade:
            lerValidade(p)

        }));

        // EMBALAGEM = quantidade de unidades por caixa desse SKU.
        // É um atributo do produto, então pega da posição de apanha
        // primeiro; se não tiver (ou vier 0/1), tenta achar nos
        // pulmões. Se nada tiver embalagem > 1, o item é
        // considerado "de fato contado por unidade" (embalagem 1).

        const embalagemApanha =
        Number(posicaoApanha?.EMBALAGEM || 0);

        const embalagemItem =
        embalagemApanha > 1
        ? embalagemApanha
        : (pulmoes.find(p=>p.embalagem > 1)?.embalagem || embalagemApanha || 1);

        const valorUnitario =
        mapaValores[icChaveSku(sku)] ?? null;

        const diferencaNum =
        colDiferenca
        ? parseNumeroPtBR(linha[colDiferenca])
        : null;

        // impacto financeiro da divergência:
        // quantidade divergente (comercial vs CD)
        // multiplicada pelo custo unitário.
        // positivo = ganho (sobra) / negativo = perda (falta)

        const valorDivergencia =
        (valorUnitario !== null && diferencaNum !== null)
        ? diferencaNum * valorUnitario
        : null;

        resultado.push({

            sku,

            descricao:
            colDescricao
            ? String(linha[colDescricao] || "").trim()
            : "",

            diferenca:
            colDiferenca
            ? linha[colDiferenca]
            : null,

            status:
            colStatus
            ? linha[colStatus]
            : null,

            enderecoApanha,

            seqEnderecoApanha,

            quantidadeApanha,

            validadeApanha,

            depositoApanha:
            lerDepositoPosicao(posicaoApanha),

            pavilhao:
            obterPavilhaoPosicao(posicaoApanha),

            pulmoes,

            qtdPulmoes: pulmoes.length,

            embalagem: embalagemItem,

            valorUnitario,

            valorDivergencia

        });

    });

    resultado.sort(
        (a,b)=>a.sku.localeCompare(
            b.sku,
            "pt-BR",
            {numeric:true}
        )
    );

    console.log(
        "Itens no comparativo:",
        resultado.length
    );

    // cada etapa isolada: se uma falhar, avisa no
    // console qual foi (em vez de travar tudo e
    // cair só no "erro genérico"), e as outras
    // etapas continuam rodando normalmente

    compComparativoProcessado = true;

    try{
        atualizarKPIs();
    }
    catch(erro){
        console.error("Falha em atualizarKPIs():", erro);
    }

    try{
        popularFiltroDeposito();
    }
    catch(erro){
        console.error("Falha em popularFiltroDeposito():", erro);
    }

    try{
        popularFiltroRua();
    }
    catch(erro){
        console.error("Falha em popularFiltroRua():", erro);
    }

    try{
        popularFiltroSku();
    }
    catch(erro){
        console.error("Falha em popularFiltroSku():", erro);
    }

    try{
        if(compFiltroSkuExcel !== null){
            compAtualizarResultadosExcel();
        }
        else{
            renderizarCards();
            compMostrarEstadoExcel();
        }
    }
    catch(erro){
        console.error("Falha em renderizarCards():", erro);
        throw erro;
    }

    try{
        salvarResumoPainelGeral();
    }
    catch(erro){
        console.error("Falha em salvarResumoPainelGeral():", erro);
    }

}

// =====================================
// RESUMO PRO PAINEL GERAL (VISÃO GERAL)
// =====================================

function salvarResumoPainelGeral(){

    try{

        const resumo = {

            atualizadoEm: new Date().toISOString(),

            totalItens: resultado.length,

            semApanha: resultado.filter(
                x=>!x.enderecoApanha
            ).length,

            semPulmao: resultado.filter(
                x=>x.qtdPulmoes===0
            ).length,

            totalPulmoes: resultado.reduce(
                (s,x)=>s+x.qtdPulmoes,
                0
            ),

            diferencasNegativas: resultado.filter(
                x=>Number(x.diferenca) < 0
            ).length

        };

        localStorage.setItem(
            "painelGeral_comparativo",
            JSON.stringify(resumo)
        );

    }

    catch(erro){

        console.error(
            "Não consegui salvar o resumo pro painel geral:",
            erro
        );

    }

}

// =====================================
// KPIs
// =====================================

// escreve texto num elemento só se ele existir —
// evita que um elemento faltando (ex: index.html
// desatualizado) quebre o processamento inteiro
// e dispare o alerta de erro mesmo com dados ok

function setTexto(id, valor){

    const elemento =
    document.getElementById(id);

    if(!elemento){

        console.warn(
            `Elemento #${id} não encontrado no HTML (verifique se o index.html está atualizado).`
        );

        return;

    }

    elemento.innerText = valor;

}

// formata moeda completa, sempre com 2 casas
// (usada nos cards de item, impressão e WhatsApp,
// onde tem espaço de sobra)

function formatarMoeda(valor){

    return valor.toLocaleString(
        "pt-BR",
        {style:"currency",currency:"BRL"}
    );

}

// formata moeda compacta ("R$ 1,5 mi", "R$ 468,7 mil")
// usada só nos KPIs do topo, que têm largura fixa
// e estouram com números grandes

function formatarMoedaCompacta(valor){

    return valor.toLocaleString(
        "pt-BR",
        {
            style:"currency",
            currency:"BRL",
            notation:"compact",
            maximumFractionDigits:1
        }
    );

}

// escreve um valor em R$ num KPI já formatado de forma
// compacta, mas guarda o valor cheio no title (tooltip
// ao passar o mouse) pra não perder a precisão

function setTextoMoeda(id, valor){

    const elemento =
    document.getElementById(id);

    if(!elemento){

        console.warn(
            `Elemento #${id} não encontrado no HTML (verifique se o index.html está atualizado).`
        );

        return;

    }

    elemento.innerText =
    Math.abs(valor) < 1000000 ? formatarMoeda(valor) : formatarMoedaCompacta(valor);

    elemento.title =
    formatarMoeda(valor);

}

function atualizarKPIs(dados = resultado){

    setTexto(
        "kpiTotal",
        dados.length
    );

    setTexto(
        "kpiSemApanha",
        dados.filter(x=>!x.enderecoApanha).length
    );

    setTexto(
        "kpiSemPulmao",
        dados.filter(x=>x.qtdPulmoes === 0).length
    );

    setTexto(
        "kpiTotalPulmoes",
        dados.reduce((s,x)=>s + x.qtdPulmoes, 0)
    );

    setTexto(
        "kpiUm",
        dados.filter(x=>x.qtdPulmoes === 1).length
    );

    setTexto(
        "kpiDois",
        dados.filter(x=>x.qtdPulmoes === 2).length
    );

    setTexto(
        "kpiTres",
        dados.filter(x=>x.qtdPulmoes === 3).length
    );

    setTexto(
        "kpiQuatroMais",
        dados.filter(x=>x.qtdPulmoes >= 4).length
    );

    const valorGanho =
    dados
    .filter(x=>typeof x.valorDivergencia === "number" && !isNaN(x.valorDivergencia) && x.valorDivergencia > 0)
    .reduce((s,x)=>s + x.valorDivergencia, 0);

    const valorPerda =
    dados
    .filter(x=>typeof x.valorDivergencia === "number" && !isNaN(x.valorDivergencia) && x.valorDivergencia < 0)
    .reduce((s,x)=>s + Math.abs(x.valorDivergencia), 0);

    setTextoMoeda(
        "kpiValorGanho",
        valorGanho
    );

    setTextoMoeda(
        "kpiValorPerda",
        valorPerda
    );

    // valor absoluto: soma do ganho com a perda,
    // representa o impacto financeiro total das
    // divergências, sem compensar um lado com o outro

    const valorAbsoluto =
    valorGanho + valorPerda;

    setTextoMoeda(
        "kpiValorAbsoluto",
        valorAbsoluto
    );

    atualizarDistribuicaoVisual(dados);

}

// Percentuais calculados exclusivamente sobre os SKUs que possuem pulmão.
function atualizarDistribuicaoVisual(dados){
    const contagens = [0, 0, 0, 0];
    for(const item of dados){
        const n = Number(item.qtdPulmoes);
        if(n > 0) contagens[Math.min(4,n)-1]++;
    }
    const total = contagens.reduce((a,b)=>a+b,0);
    const barra = document.getElementById("distribuicaoBarra");
    if(!barra) return;
    const rotulos = ["1 pulmão", "2 pulmões", "3 pulmões", "4 ou mais pulmões"];
    barra.setAttribute("aria-label", total ? rotulos.map((r,i)=>r + ": " + contagens[i].toLocaleString("pt-BR")).join("; ") : "Nenhum SKU com pulmão");
    contagens.forEach((n,i)=>{
        const seg = document.getElementById("distSeg"+(i+1));
        if(!seg) return;
        const pct = total ? n / total * 100 : 0;
        const label = pct.toLocaleString("pt-BR",{minimumFractionDigits:1,maximumFractionDigits:1}) + "%";
        seg.hidden = !n;
        seg.style.flexBasis = pct + "%";
        seg.textContent = pct >= 9 ? label : "";
        seg.title = rotulos[i] + ": " + n.toLocaleString("pt-BR") + " (" + label + ")";
    });
}

function dashboardEscape(v){
    return String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}

function dashboardEndereco(endereco, seq){
    return endereco ? dashboardEscape(endereco) + (seq ? `<small class="dashboard-seq">SEQ ${dashboardEscape(seq)}</small>` : "") : "—";
}

// =====================================
// RENDERIZAR CARDS
// =====================================

// Cards desenhados em lotes: o primeiro aparece na hora e o
// resto entra quadro a quadro, sem congelar a tela. Um novo
// filtro cancela o desenho anterior que ainda não terminou.
const CARDS_PRIMEIRO_LOTE = 120;
const CARDS_POR_LOTE = 250;
let renderCardsToken = 0;

function renderizarCards(dados = resultado){

    const container =
    document.getElementById("cardsContainer");

    const token = ++renderCardsToken;
    const contador = document.getElementById("dashboardItensCount");
    if(contador) contador.textContent = "(" + dados.length.toLocaleString("pt-BR") + ")";

    if(!dados.length){

        container.innerHTML =
        `<p style="text-align:center;color:#6b7280;padding:40px;grid-column:1/-1;">
        Nenhum item encontrado com esses filtros.
        </p>`;

        return;

    }

    const montarCard = item=>{
        const pulmoes = item.pulmoes || [];
        const primeiroPulmao = pulmoes[0] || {};
        const local = item.enderecoApanha ? {
            endereco:item.enderecoApanha, deposito:item.depositoApanha, pavilhao:item.pavilhao
        } : primeiroPulmao;
        const rua = local.endereco ? extrairRua(local.endereco) : null;
        const diferenca = item.diferenca;
        const temDif = diferenca !== null && diferenca !== undefined && diferenca !== "";
        const difNum = temDif ? parseNumeroPtBR(diferenca) : null;
        const difClasse = difNum < 0 ? "negativa" : difNum > 0 ? "positiva" : "neutra";
        const difTexto = difNum > 0 && !String(diferenca).trim().startsWith("+") ? "+" + diferenca : diferenca;
        const valor = item.valorDivergencia;
        const temValor = typeof valor === "number" && Number.isFinite(valor);
        const temUnitario = typeof item.valorUnitario === "number" && Number.isFinite(item.valorUnitario);
        const status = !item.enderecoApanha ? "item-card--critico" :
            !pulmoes.length ? "item-card--atencao" : "item-card--ok";
        const linha = (tipo, endereco, seq, deposito, qtd)=>`
            <tr><td>${tipo}</td><td>${dashboardEndereco(endereco,seq)}</td><td>${deposito ? dashboardEscape(deposito) : "—"}</td><td>${qtd === null || qtd === undefined ? "—" : dashboardEscape(qtd)}</td></tr>`;
        const detalhes = (item.enderecoApanha ? linha("Apanha",item.enderecoApanha,item.seqEnderecoApanha,item.depositoApanha,item.quantidadeApanha) : "") +
            pulmoes.map(p=>linha("Pulmão",p.endereco,p.seqEndereco,p.deposito,p.quantidade)).join("");
        return `
        <article class="item-card dashboard-item ${status}">
            <div class="dashboard-item-linha">
                <div class="dashboard-produto">
                    <strong>SKU ${dashboardEscape(item.sku)}</strong>
                    <span>${dashboardEscape(item.descricao || "Sem descrição")}</span>
                    ${etiquetaFormaAbast(item.sku)}
                </div>
                <div class="dashboard-local">
                    <div><small>Depósito</small><b>${local.deposito ? dashboardEscape(local.deposito) : "—"}</b></div>
                    <div><small>Pavilhão</small><b>${local.pavilhao && local.pavilhao !== "Sem Pavilhão" ? dashboardEscape(local.pavilhao) : "—"}</b></div>
                    <div><small>Rua</small><b>${rua === null ? "—" : dashboardEscape(rua)}</b></div>
                </div>
                <div class="dashboard-endereco"><small>Endereço (pulmão)</small><b>${dashboardEndereco(primeiroPulmao.endereco,primeiroPulmao.seqEndereco)}</b>
                    ${pulmoes.length > 1 ? `<span class="dashboard-mais">+${pulmoes.length-1} endereços</span>` : ""}
                </div>
                <div class="dashboard-endereco"><small>Endereço (apanha)</small><b>${dashboardEndereco(item.enderecoApanha,item.seqEnderecoApanha)}</b></div>
                <div class="dashboard-dif"><small>Diferença</small><span class="badge-diferenca ${difClasse}">${temDif ? dashboardEscape(difTexto) : "—"}</span></div>
                <div class="dashboard-num"><small>Qtd. apanha</small><b>${item.enderecoApanha ? dashboardEscape(item.quantidadeApanha ?? "—") : "—"}</b></div>
                <div class="dashboard-num"><small>Pulmões</small><b>${dashboardEscape(item.qtdPulmoes)}</b></div>
                <div class="dashboard-impacto"><small>Valor divergente</small><strong class="${temValor ? valor >= 0 ? "item-valor--ganho" : "item-valor--perda" : ""}">${temValor ? dashboardEscape(formatarMoeda(valor)) : "—"}</strong></div>
            </div>
            <details class="dashboard-item-detalhes">
                <summary>Endereços e quantidades ${temUnitario ? `· Custo unitário: ${dashboardEscape(formatarMoeda(item.valorUnitario))}` : ""}</summary>
                <div class="dashboard-detalhes-corpo">
                    <table><thead><tr><th>Tipo</th><th>Endereço</th><th>Depósito</th><th>Qtd. sistema</th></tr></thead>
                    <tbody>${detalhes || '<tr><td colspan="4">Sem endereço</td></tr>'}</tbody></table>
                </div>
            </details>
        </article>`;
    };

    const montarLote = (inicio, fim)=>{

        let html = "";

        for(let i = inicio; i < fim && i < dados.length; i++){

            html += montarCard(dados[i]);

        }

        return html;

    };

    container.innerHTML = montarLote(0, CARDS_PRIMEIRO_LOTE);

    let pos = CARDS_PRIMEIRO_LOTE;

    const proximoLote = ()=>{

        if(token !== renderCardsToken || pos >= dados.length) return;

        container.insertAdjacentHTML("beforeend", montarLote(pos, pos + CARDS_POR_LOTE));

        pos += CARDS_POR_LOTE;

        requestAnimationFrame(proximoLote);

    };

    requestAnimationFrame(proximoLote);

}

// =====================================
// FILTROS
// =====================================

// extrai o número da rua (CODRUA) a partir de um
// endereço no formato "RUA.PREDIO.APTO.SALA"

function extrairRua(endereco){

    if(!endereco){

        return null;

    }

    const rua = String(endereco).split(".")[0];

    const numero = Number(rua);

    return isNaN(numero) ? rua : numero;

}

// monta o dropdown de ruas (checkboxes), mostrando SÓ as
// ruas dos depósitos marcados no filtro de Depósito (e dos
// pavilhões marcados, para os depósitos que têm pavilhão).
// - Antes de processar: lista fixa de PAVILHOES (mesma
//   referência oficial de Pavilhão_1/2/3 e Perecível).
// - Depois de processar: ruas reais da Posição de
//   Endereços, agrupadas por depósito (e pavilhão).

function popularFiltroRua(){

    const opcoes =
    document.getElementById("filtroRuaOpcoes");

    if(!opcoes) return;

    const itensAntes =
    Array.from(document.querySelectorAll(".filtroRuaItem"));

    const marcadasAntes =
    new Set(itensAntes.filter(c=> c.checked).map(c=> c.value));

    // seleção feita na lista fixa ("?|rua") vale pra rua
    // de mesmo número em qualquer depósito
    const ruasMarcadasSemDeposito =
    new Set(
        itensAntes
        .filter(c=> c.checked && c.dataset.deposito === "?")
        .map(c=> c.dataset.rua)
    );

    const estavamTodas =
    !itensAntes.length || marcadasAntes.size === itensAntes.length;

    const itensPav =
    Array.from(document.querySelectorAll(".filtroPavilhaoItem"));

    const pavilhoesVisiveis =
    itensPav.length
    ? new Set(itensPav.filter(c=> c.checked).map(c=> c.value))
    : null;

    const nomesPavilhao =
    PAVILHOES.map(p => p.nome).concat(["Sem Pavilhão"]);

    const ordemRua = (x,y)=>
    String(x).localeCompare(String(y), "pt-BR", {numeric:true});

    // grupos: [{titulo, deposito, ruas:[...]}]
    const grupos = [];

    if(!ruasPorDepositoPosicoes){

        nomesPavilhao.forEach(nome=>{

            if(pavilhoesVisiveis && !pavilhoesVisiveis.has(nome)) return;

            const pav = PAVILHOES.find(p => p.nome === nome);

            const ruas = [];

            (pav?.ruas || []).forEach(([ruaInicio, ruaFim])=>{

                for(let r = ruaInicio; r <= ruaFim; r++) ruas.push(r);

            });

            if(ruas.length) grupos.push({titulo:nome, deposito:"?", ruas});

        });

    }
    else{

        const depositosFiltro =
        obterDepositosFiltroAtual();

        const depositos =
        Array.from(ruasPorDepositoPosicoes.keys())
        .filter(d=> !depositosFiltro || depositosFiltro.has(d))
        .sort((a,b)=> (a === "") - (b === "") || ordemRua(a,b));

        const variosDepositos =
        ruasPorDepositoPosicoes.size > 1;

        depositos.forEach(dep=>{

            const porPav = ruasPorDepositoPosicoes.get(dep);

            if(!depositoTemPavilhao(dep)){

                const ruas = Array.from(porPav.get(null) || []).sort(ordemRua);

                if(ruas.length) grupos.push({titulo:nomeDeposito(dep), deposito:dep, ruas});

                return;

            }

            nomesPavilhao.forEach(nome=>{

                if(pavilhoesVisiveis && !pavilhoesVisiveis.has(nome)) return;

                const ruas = Array.from(porPav.get(nome) || []).sort(ordemRua);

                if(!ruas.length) return;

                grupos.push({
                    titulo: variosDepositos ? `${nomeDeposito(dep)} · ${nome}` : nome,
                    deposito: dep,
                    ruas
                });

            });

        });

    }

    if(!grupos.length){

        const depositosFiltro = obterDepositosFiltroAtual();

        opcoes.innerHTML =
        `<p class="ic-aviso-vazio">${
            depositosFiltro && !depositosFiltro.size
            ? "Selecione ao menos um depósito para listar as ruas."
            : "Nenhuma rua encontrada para o(s) depósito(s) e pavilhão(ões) selecionado(s)."
        }</p>`;

        atualizarLabelRua();

        return;

    }

    const todasChaves =
    grupos.flatMap(g => g.ruas.map(r => chaveRuaFiltro(g.deposito, r)));

    const algumaMantida =
    todasChaves.some(k => marcadasAntes.has(k)) ||
    grupos.some(g => g.ruas.some(r => ruasMarcadasSemDeposito.has(String(r).padStart(3,"0"))));

    const marcarTodas =
    estavamTodas || !algumaMantida;

    let html = `
    <label class="filtro-pavilhao-item filtro-pavilhao-todos">
        <input
            type="checkbox"
            id="filtroRuaTodos"
            onchange="alternarTodasRuas(this)">
        Todas as Ruas
    </label>
    <div class="filtro-pavilhao-separador"></div>
    `;

    grupos.forEach(({titulo, deposito, ruas})=>{

        html += `<div class="filtro-rua-grupo-titulo">${titulo}</div>`;

        ruas.forEach(rua=>{

            const chave = chaveRuaFiltro(deposito, rua);

            const rotulo =
            String(rua).padStart(3,"0");

            const marcado =
            marcarTodas ||
            marcadasAntes.has(chave) ||
            ruasMarcadasSemDeposito.has(rotulo);

            html += `
            <label class="filtro-pavilhao-item">
                <input
                    type="checkbox"
                    class="filtroRuaItem"
                    value="${chave}"
                    data-rua="${rotulo}"
                    data-deposito="${deposito}"
                    ${marcado ? "checked" : ""}
                    onchange="atualizarSelecaoRuas()">
                Rua ${rotulo}
            </label>
            `;

        });

    });

    opcoes.innerHTML = html;

    const chkTodos =
    document.getElementById("filtroRuaTodos");

    if(chkTodos){

        chkTodos.checked =
        Array.from(document.querySelectorAll(".filtroRuaItem"))
        .every(chk => chk.checked);

    }

    atualizarLabelRua();

}

// =====================================
// FILTRO DE SKU (multi-seleção, mesmo
// padrão do filtro de rua/pavilhão)
// =====================================

function popularFiltroSku(){

    const lista =
    document.getElementById("filtroSkuLista");

    if(!lista) return;

    // preserva a seleção atual (se já existir) antes
    // de reconstruir a lista de checkboxes

    const marcadosAntes =
    new Set(
        Array.from(
            document.querySelectorAll(".filtroSkuItem")
        )
        .filter(chk => chk.checked)
        .map(chk => chk.value)
    );

    const haviaSelecaoAnterior =
    document.querySelectorAll(".filtroSkuItem").length > 0;

    let html = "";

    resultado.forEach(item=>{

        const marcado =
        !haviaSelecaoAnterior ||
        marcadosAntes.has(item.sku);

        const descricaoEscapada =
        (item.descricao || "")
        .replace(/"/g,"&quot;");

        html += `
        <label class="filtro-pavilhao-item filtro-sku-item" data-sku-busca="${item.sku.toLowerCase()} ${descricaoEscapada.toLowerCase()}">
            <input
                type="checkbox"
                class="filtroSkuItem"
                value="${item.sku}"
                ${marcado ? "checked" : ""}
                onchange="atualizarSelecaoSkus()">
            <span class="filtro-sku-item-textos">
                <span class="filtro-sku-item-sku">#${item.sku}</span>
                <span class="filtro-sku-item-desc">${item.descricao || "Sem descrição"}</span>
            </span>
        </label>
        `;

    });

    lista.innerHTML = html;

    const buscaAtual =
    document.getElementById("filtroSkuBusca");

    if(buscaAtual) buscaAtual.value = "";

    atualizarLabelSku();

}

function toggleSkuDropdown(){

    const opcoes =
    document.getElementById("filtroSkuOpcoes");

    if(!opcoes) return;

    opcoes.style.display =
    opcoes.style.display === "none"
    ? "block"
    : "none";

}

function alternarTodosSkus(chkTodos){

    document
    .querySelectorAll(".filtroSkuItem")
    .forEach(chk=>{

        chk.checked = chkTodos.checked;

    });

    atualizarLabelSku();

    if(typeof aplicarFiltros === "function"){

        aplicarFiltros();

    }

}

function atualizarSelecaoSkus(){

    const itens =
    document.querySelectorAll(".filtroSkuItem");

    const chkTodos =
    document.getElementById("filtroSkuTodos");

    const todosMarcados =
    Array.from(itens)
    .every(chk => chk.checked);

    if(chkTodos){

        chkTodos.checked = todosMarcados;

    }

    atualizarLabelSku();

    if(typeof aplicarFiltros === "function"){

        aplicarFiltros();

    }

}

function atualizarLabelSku(){

    const label =
    document.getElementById("filtroSkuLabel");

    if(!label) return;

    const itens =
    Array.from(
        document.querySelectorAll(".filtroSkuItem")
    );

    const marcados =
    itens.filter(chk => chk.checked);

    if(!itens.length){

        label.innerText = "Todos os SKUs";

    }
    else if(marcados.length === 0){

        label.innerText = "Nenhum SKU";

    }
    else if(marcados.length === itens.length){

        label.innerText = "Todos os SKUs";

    }
    else if(marcados.length <= 2){

        label.innerText =
        marcados
        .map(chk => `#${chk.value}`)
        .join(", ");

    }
    else{

        label.innerText =
        `${marcados.length} SKUs selecionados`;

    }

}

// busca dentro do dropdown: só filtra visualmente
// quais checkboxes aparecem na lista, não mexe na
// seleção marcada nem no filtro já aplicado

function filtrarListaSkus(){

    const busca =
    (document.getElementById("filtroSkuBusca")?.value || "")
    .toLowerCase()
    .trim();

    document
    .querySelectorAll(".filtro-sku-item")
    .forEach(label=>{

        const alvo =
        label.dataset.skuBusca || "";

        label.style.display =
        (busca === "" || alvo.includes(busca))
        ? "flex"
        : "none";

    });

}

// Array vazio = todos marcados = sem filtro (mesmo
// comportamento do filtro de rua/pavilhão).
function obterSkusFiltroAtual(){

    const itens =
    Array.from(
        document.querySelectorAll(".filtroSkuItem")
    );

    if(!itens.length){

        return [];

    }

    const marcados =
    itens.filter(chk => chk.checked);

    if(marcados.length === itens.length){

        return [];

    }

    return marcados.map(chk => chk.value);

}

// =====================================
// FILTRO EXCEL — COMPARATIVO DE ESTOQUE
// Reutiliza a biblioteca e o reconhecimento de colunas do Inventário,
// sem compartilhar a seleção entre as duas abas.
// =====================================

function compSkuPassaExcel(item){
    return compFiltroSkuExcel === null || compFiltroSkuExcel.has(icChaveSku(item.sku));
}

function compMostrarEstadoExcel(mensagem = "", dadosFiltrados = null){
    const status = document.getElementById("compStatusFiltroExcel");
    const limpar = document.getElementById("compLimparFiltroExcel");
    if(!status || !limpar) return;
    limpar.disabled = compExcelEstado === "inativo";
    status.classList.toggle("ic-excel-erro", compExcelEstado === "erro");
    if(mensagem){
        status.textContent = mensagem;
        return;
    }
    if(compExcelEstado === "lendo" || compExcelEstado === "erro") return;
    if(compFiltroSkuExcel === null){
        status.textContent = "Sem filtro Excel. Use uma coluna Código, SEQPRODUTO ou SKU.";
        return;
    }
    const fmt = n => n.toLocaleString("pt-BR");
    const prefixo = compNomeFiltroExcel + " · " + fmt(compFiltroSkuExcel.size) + " SKUs únicos importados";
    if(!compComparativoProcessado){
        status.textContent = prefixo + " · Processe o comparativo para localizar os produtos.";
        return;
    }
    const encontrados = new Set(resultado.filter(compSkuPassaExcel).map(item => icChaveSku(item.sku)));
    const selecionados = new Set((dadosFiltrados ?? obterFiltrado()).map(item => icChaveSku(item.sku)));
    status.textContent = prefixo + " · " + fmt(encontrados.size) + " encontrados no comparativo · " +
        fmt(selecionados.size) + " nos filtros atuais · " + fmt(compFiltroSkuExcel.size - encontrados.size) +
        " não encontrados.";
}

function compAtualizarResultadosExcel(){
    if(!compComparativoProcessado){
        compMostrarEstadoExcel();
        return;
    }
    const dados = obterFiltrado();
    renderizarCards(dados);
    // Sem Excel, os KPIs continuam mostrando a base completa, como antes.
    atualizarKPIs(compFiltroSkuExcel === null ? resultado : dados);
    compMostrarEstadoExcel("", dados);
}

async function compImportarFiltroExcel(arquivo){
    const leitura = ++compExcelLeitura;
    compExcelEstado = "lendo";
    compMostrarEstadoExcel("Lendo " + arquivo.name + "...");
    try{
        if(!/\.xlsx$/i.test(arquivo.name)) throw new Error("Selecione um arquivo .xlsx.");
        if(typeof IC_XLSX === "undefined" || !IC_XLSX?.read) throw new Error("Leitor Excel indisponível. Recarregue a página com Ctrl+F5.");
        const bytes = await arquivo.arrayBuffer();
        if(leitura !== compExcelLeitura) return;
        const importado = icExtrairSkusExcel(IC_XLSX.read(new Uint8Array(bytes), {type:"array"}));
        compFiltroSkuExcel = importado.skus;
        compNomeFiltroExcel = arquivo.name + " (" + importado.aba + ")";
        compExcelEstado = "ativo";
        compAtualizarResultadosExcel();
    }catch(erro){
        if(leitura !== compExcelLeitura) return;
        compExcelEstado = "erro";
        compMostrarEstadoExcel("Não foi possível importar: " + erro.message + " Importe outro Excel ou clique em Limpar para liberar a impressão.");
    }
}

function compLimparFiltroExcel(){
    ++compExcelLeitura;
    compFiltroSkuExcel = null;
    compNomeFiltroExcel = "";
    compExcelEstado = "inativo";
    document.getElementById("compArquivoFiltroExcel").value = "";
    compAtualizarResultadosExcel();
}

function compExcelPermiteExportar(){
    if(compExcelEstado === "lendo" || compExcelEstado === "erro"){
        alert("Aguarde a leitura do Excel ou corrija/limpe o filtro antes de gerar o relatório filtrado.");
        return false;
    }
    return true;
}

document.getElementById("compEscolherFiltroExcel")?.addEventListener("click", ()=>{
    document.getElementById("compArquivoFiltroExcel").click();
});
document.getElementById("compArquivoFiltroExcel")?.addEventListener("change", function(){
    const arquivo = this.files[0];
    this.value = "";
    if(arquivo) compImportarFiltroExcel(arquivo);
});
document.getElementById("compLimparFiltroExcel")?.addEventListener("click", compLimparFiltroExcel);

function obterFiltrado(){

    const skusFiltro =
    obterSkusFiltroAtual();

    const qtdFiltroRaw =
    document
    .getElementById("filtroQtdPulmoes")
    .value
    .trim();

    const qtdFiltro =
    qtdFiltroRaw === ""
    ? null
    : Number(qtdFiltroRaw);

    const tipoValor =
    document
    .getElementById("filtroTipoValor")
    ?.value || "todos";

    const ordenarPor =
    document
    .getElementById("ordenarPor")
    ?.value || "sku";

    const ruasFiltro =
    obterRuasFiltroAtual();

    const pavilhoesFiltro =
    obterPavilhoesFiltroAtual();

    const depositosFiltro =
    obterDepositosFiltroAtual();

    const formaFiltro =
    document
    .getElementById("filtroFormaAbast")
    ?.value || "todos";

    // Sets: consulta O(1) dentro do laço (com includes() em
    // array, cada item varria a lista inteira de ruas/SKUs)
    const skusSet = new Set(skusFiltro);
    const nenhumSkuMarcado = (() => {
        const itens = Array.from(document.querySelectorAll(".filtroSkuItem"));
        return itens.length > 0 && itens.every(chk => !chk.checked);
    })();
    const ruasSet = new Set(ruasFiltro);
    const pavilhoesSet = new Set(pavilhoesFiltro);

    let filtrado = resultado.filter(item=>{

        // SKU: multi-seleção — array vazio = sem
        // filtro (todos), senão precisa estar marcado

        const skuOk =

            !nenhumSkuMarcado && (!skusFiltro.length ||

            skusSet.has(item.sku)) && compSkuPassaExcel(item);

        // filtro EXATO — não é "a partir de"

        const qtdOk =

            qtdFiltro === null ||

            item.qtdPulmoes === qtdFiltro;

        // ganho = divergência positiva (sobra) /
        // perda = divergência negativa (falta) —
        // só considera item com valor calculado

        const temValor =
        typeof item.valorDivergencia === "number" &&
        !isNaN(item.valorDivergencia);

        const valorOk =

            tipoValor === "todos" ||

            (tipoValor === "ganho" && temValor && item.valorDivergencia > 0) ||

            (tipoValor === "perda" && temValor && item.valorDivergencia < 0);

        // item de depósito sem pavilhão (ex.: depósito 4)
        // não é escondido pelo filtro de Pavilhão
        const pavilhaoOk =

            !pavilhoesFiltro.length ||

            item.pavilhao === null ||

            pavilhoesSet.has(item.pavilhao);

        // depósito: bate se a apanha OU qualquer pulmão
        // do item estiver num depósito marcado

        const depositoOk =

            !depositosFiltro ||

            (item.enderecoApanha && depositosFiltro.has(item.depositoApanha)) ||

            item.pulmoes.some(p=> depositosFiltro.has(p.deposito));

        // rua: bate se a rua da apanha OU a rua de
        // qualquer pulmão do item corresponder ao filtro

        // rua: bate se a rua da apanha OU a rua de
        // qualquer pulmão do item estiver entre as
        // ruas marcadas no filtro

        const ruaOk =

            !ruasFiltro.length ||

            (item.enderecoApanha &&
             ruasSet.has(chaveRuaFiltro(item.depositoApanha, item.enderecoApanha))) ||

            item.pulmoes.some(p=>
                ruasSet.has(chaveRuaFiltro(p.deposito, p.endereco))
            );

        // forma de abastecimento (só filtra se o arquivo foi carregado)

        const regForma = obterFormaAbast(item.sku);

        const formaOk =

            formaFiltro === "todos" ||

            !mapaFormaAbast ||

            (formaFiltro === "sem" && !regForma) ||

            (regForma && regForma.tipo === formaFiltro);

        return skuOk && qtdOk && valorOk && pavilhaoOk && depositoOk && ruaOk && formaOk;

    });

    // ordenação — por padrão já vem por SKU (resultado
    // já está ordenado assim); "maior ganho"/"maior perda"
    // reordenam pelo impacto financeiro. Itens sem valor
    // calculado vão pro final, não pro topo

    if(ordenarPor === "maiorGanho"){

        filtrado = filtrado.slice().sort((a,b)=>{

            const valorA =
            typeof a.valorDivergencia === "number" ? a.valorDivergencia : -Infinity;

            const valorB =
            typeof b.valorDivergencia === "number" ? b.valorDivergencia : -Infinity;

            return valorB - valorA;

        });

    }
    else if(ordenarPor === "maiorPerda"){

        filtrado = filtrado.slice().sort((a,b)=>{

            const valorA =
            typeof a.valorDivergencia === "number" ? a.valorDivergencia : Infinity;

            const valorB =
            typeof b.valorDivergencia === "number" ? b.valorDivergencia : Infinity;

            return valorA - valorB;

        });

    }

    return filtrado;

}

// Agrupa cliques seguidos nos filtros num único recálculo
let timerFiltros = null;

function aplicarFiltros(){

    clearTimeout(timerFiltros);

    timerFiltros = setTimeout(()=>{

        if(compFiltroSkuExcel !== null){
            compAtualizarResultadosExcel();
        }
        else{
            renderizarCards(obterFiltrado());
        }

    }, 60);

}

window.addEventListener("load",()=>{

    document
    .getElementById("filtroQtdPulmoes")
    ?.addEventListener(
        "input",
        aplicarFiltros
    );

    document
    .getElementById("filtroTipoValor")
    ?.addEventListener(
        "change",
        aplicarFiltros
    );

    document
    .getElementById("ordenarPor")
    ?.addEventListener(
        "change",
        aplicarFiltros
    );

    document
    .getElementById("filtroFormaAbast")
    ?.addEventListener(
        "change",
        aplicarFiltros
    );

});

// =====================================
// IMPRIMIR
// =====================================

// endereço "principal" do item pra fins de ordenação
// na impressão de contagem — apanha primeiro, senão o
// primeiro pulmão cadastrado. Quem não tem endereço
// nenhum vai pro final da lista.

function enderecoPrincipal(item){

    if(item.enderecoApanha){

        return item.enderecoApanha;

    }

    if(item.pulmoes.length){

        return item.pulmoes[0].endereco;

    }

    return null;

}

const COLLATOR_ENDERECO = new Intl.Collator("pt-BR", {numeric:true});

function imprimirContagem(){

    if(!compExcelPermiteExportar()) return;

    // ordem de impressão: por endereço (rua), A - Z —
    // não pela ordem de SKU/tela. Compara numericamente
    // cada segmento do endereço (RUA.PREDIO.APTO.SALA)
    // pra "072" vir antes de "104", por exemplo.

    const dados =
    obterFiltrado()
    .slice()
    .sort((a,b)=>{

        const enderecoA = enderecoPrincipal(a);
        const enderecoB = enderecoPrincipal(b);

        if(!enderecoA && !enderecoB) return 0;
        if(!enderecoA) return 1;
        if(!enderecoB) return -1;

        return COLLATOR_ENDERECO.compare(enderecoA, enderecoB);

    });

    // validade x data da impressão (alerta em até 20 dias)
    const hojeImpressao = icHojeMeiaNoite();

    let alertasValidade = 0;

    if(!dados.length){

        alert(
            "Nenhum item pra imprimir com os filtros atuais."
        );

        return;

    }

    const janela = window.open("", "_blank");

    if(!janela){

        alert("Permita pop-ups para este site.");

        return;

    }

    let html = `
<!DOCTYPE html>
<html lang="pt-BR">

<head>

<meta charset="UTF-8">

<title>Relatório de Contagem — CD x Comercial</title>

<style>

@page{

    size:A4 portrait;

    margin:10mm;

}

*{

    box-sizing:border-box;

}

body{

    font-family:Arial,Helvetica,sans-serif;

    color:#222;

    margin:0;

}

h1{

    margin:0 0 4px 0;

    text-align:center;

    color:#1e3a8a;

    font-size:18px;

}

.info{

    display:flex;

    justify-content:space-between;

    margin-bottom:14px;

    font-size:12px;

}

.item{

    border:1px solid #d9d9d9;

    border-radius:8px;

    padding:12px;

    margin-bottom:10px;

    page-break-inside:avoid;

}

.item-topo{

    display:flex;

    justify-content:space-between;

    align-items:flex-start;

    border-bottom:1px solid #eee;

    padding-bottom:6px;

    margin-bottom:6px;

}

.sku{

    font-weight:bold;

    font-size:15px;

    color:#1e3a8a;

}

.descricao{

    font-size:12px;

    color:#444;

}

.diferenca{

    font-size:11px;

    font-weight:bold;

    padding:3px 8px;

    border-radius:10px;

    background:#f3f4f6;

    white-space:nowrap;

}

.linha{

    font-size:12px;

    margin-top:4px;

}

.linha b{

    color:#1e3a8a;

}

.enderecos{

    width:100%;

    border-collapse:collapse;

    margin-top:4px;

    font-size:11px;

}

.enderecos th{

    text-align:left;

    font-size:9px;

    text-transform:uppercase;

    letter-spacing:.03em;

    color:#6b7280;

    padding:3px 6px;

    border-bottom:1px solid #d9d9d9;

}

.enderecos td{

    padding:3px 6px;

    border-bottom:1px solid #f0f0f0;

}

.enderecos td.tag{

    font-weight:bold;

    color:#1e3a8a;

}

.enderecos td.tag .seq-end{

    font-weight:normal;

    font-size:9px;

    color:#6b7280;

    margin-left:4px;

    white-space:nowrap;

}

.enderecos tr.apanha td.tag{

    color:#2E63A8;

}

.enderecos td.tag .val{
    font-weight:normal;
    font-size:9px;
    color:#6b7280;
    margin-top:1px;
}

.enderecos td.tag .val-alerta{
    display:inline-block;
    font-weight:bold;
    color:#b4232f;
    background:#fbe6e8;
    border:1px solid #D9333F;
    border-radius:8px;
    padding:1px 6px;
}

.enderecos tr.linha-alerta td{
    background:#fff6f6;
}

.item.item-alerta{
    border-left:4px solid #D9333F;
}

.aviso-validade{
    margin:-6px 0 14px;
    padding:6px 10px;
    border:1px solid #D9333F;
    border-left-width:4px;
    border-radius:4px;
    background:#fbe6e8;
    color:#b4232f;
    font-size:11.5px;
}

.enderecos td.centro{

    text-align:center;

}

.enderecos td.encontrada{

    text-align:center;

    font-weight:bold;

}

.enderecos td.encontrada .unidade-contagem{

    margin-left:6px;

    font-size:11px;

    color:#555;

}

.enderecos tr.confere td.encontrada{

    color:#1E9E5C;

}

.enderecos tr.divergente td.encontrada{

    color:#D9333F;

}

.enderecos td.encontrada input{

    width:64px;

    text-align:center;

    font-weight:bold;

    font-size:12px;

    font-family:inherit;

    color:inherit;

    border:1.3px solid #aaa;

    border-radius:4px;

    padding:2px 4px;

    background:#fff;

}

.enderecos tr.confere td.encontrada input{

    border-color:#1E9E5C;

    color:#1E9E5C;

    background:#eafaf0;

}

.enderecos tr.divergente td.encontrada input{

    border-color:#D9333F;

    color:#D9333F;

    background:#fdecee;

}

.toolbar{

    display:flex;

    justify-content:flex-end;

    gap:8px;

    margin-bottom:12px;

}

.btn-imprimir{

    background:#0E1B3D;

    color:#fff;

    border:none;

    padding:9px 18px;

    border-radius:6px;

    font-size:13px;

    font-weight:bold;

    font-family:inherit;

    cursor:pointer;

}

.aviso-contagem{

    font-size:11px;

    color:#6b7280;

    margin:-8px 0 14px 0;

}

@media print{

    .toolbar, .aviso-contagem{

        display:none;

    }

    .enderecos td.encontrada input{

        border:1px solid #999;

        -webkit-print-color-adjust:exact;

        print-color-adjust:exact;

    }

}

.apuracao{

    margin-top:8px;

    padding-top:6px;

    border-top:1px dashed #d9d9d9;

    display:flex;

    justify-content:space-between;

    font-size:12px;

    font-weight:bold;

}

@media print{

    .item,
    .val-alerta,
    .aviso-validade,
    tr.linha-alerta td{

        -webkit-print-color-adjust:exact;

        print-color-adjust:exact;

    }

}


.abast{
    display:inline-block;
    font-size:9px;
    font-weight:bold;
    padding:1px 6px;
    margin-right:4px;
    border-radius:8px;
    border:1px solid;
    white-space:nowrap;
    vertical-align:1px;
    -webkit-print-color-adjust:exact;
    print-color-adjust:exact;
}
.abast-interno{ background:#fcefdd; color:#b06e00; border-color:#e48b00; }
.abast-compra{ background:#e4ecf9; color:#2E63A8; border-color:#2E63A8; }
.abast-outro{ background:#f3f4f6; color:#555; border-color:#bbb; }
</style>

</head>

<body>

<div class="toolbar">
    <button class="btn-imprimir" onclick="window.print()">🖨️ Imprimir</button>
</div>

<h1>

📋 RELATÓRIO DE CONTAGEM — CD LOCUS x COMERCIAL

</h1>

<div class="info">

<div>

<b>Data:</b> ${new Date().toLocaleString("pt-BR")}

</div>

<div>

<b>Total:</b> ${dados.length} itens

</div>

</div>

__AVISO_VALIDADE__

<p class="aviso-contagem">Preencha a "Qtd. Encontrada" durante a contagem física. Quando o endereço indicar "CX", conte e informe em caixas; quando indicar "UN", conte e informe em unidades.</p>

`;

    dados.forEach(item=>{

        // monta as mesmas linhas de endereço da tela
        // (apanha + pulmões). A "Qtd. Encontrada" só
        // existe aqui na impressão — o operador preenche
        // na hora da contagem física, direto neste
        // documento (nada é salvo, some ao fechar/recarregar)

        const linhasEndereco = [];

        if(item.enderecoApanha){

            linhasEndereco.push({
                endereco: item.enderecoApanha,
                seqEndereco: item.seqEnderecoApanha,
                validade: icStatusValidade(item.validadeApanha, hojeImpressao),
                tipo: "Apanha",
                qtdSistema: Number(item.quantidadeApanha) || 0
            });

        }

        item.pulmoes.forEach(p=>{

            linhasEndereco.push({
                endereco: p.endereco,
                seqEndereco: p.seqEndereco,
                validade: icStatusValidade(p.validade, hojeImpressao),
                tipo: "Pulmão",
                qtdSistema: p.quantidade
            });

        });

        const alertasItem =
        linhasEndereco.filter(l => l.validade?.alerta).length;

        alertasValidade += alertasItem;

        const embalagemItem = Number(item.embalagem) || 1;

        const linhasHtml =

        linhasEndereco.length

        ? linhasEndereco.map(l=>{

            // agora todo endereço (apanha ou pulmão) sempre
            // tem uma quantidade de sistema numérica — sem
            // dado no arquivo de posições vira 0, nunca "—"

            const sistemaUn = Number(l.qtdSistema) || 0;

            // só mostra em CX quando o item realmente é
            // paletizado em caixa (embalagem > 1) e a
            // quantidade do endereço divide certinho por
            // caixa. Caixa quebrada/fracionada, quantidade
            // zerada ou item contado por unidade continua em UN.

            const podeConverterCx =
            embalagemItem > 1 && sistemaUn > 0 && sistemaUn % embalagemItem === 0;

            const unidade = podeConverterCx ? "CX" : "UN";

            const sistemaComparacao =
            podeConverterCx ? sistemaUn / embalagemItem : sistemaUn;

            return `
                <tr class="${l.tipo === "Apanha" ? "apanha" : ""}${l.validade?.alerta ? " linha-alerta" : ""}" data-linha-sku="${item.sku}">
                    <td class="tag">${l.endereco}${htmlSeqEndereco(l.seqEndereco)}${htmlValidade(l.validade)}</td>
                    <td>${l.tipo}</td>
                    <td class="encontrada">
                        <input
                            type="number"
                            inputmode="numeric"
                            placeholder=""
                            class="input-encontrada"
                            data-sku="${item.sku}"
                            data-sistema="${sistemaComparacao}"
                            data-sistema-un="${sistemaUn}"
                            data-unidade="${unidade}"
                            data-embalagem="${embalagemItem}"
                            data-sem-sistema="false"
                        ><span class="unidade-contagem">${unidade}</span>
                    </td>
                </tr>`;

          }).join("")

        : `<tr><td colspan="3">Sem endereço cadastrado</td></tr>`;

        const enderecosHtml = `
        <table class="enderecos">
            <thead>
                <tr>
                    <th>Endereço</th>
                    <th>Tipo</th>
                    <th class="centro">Qtd. Encontrada</th>
                </tr>
            </thead>
            <tbody>
                ${linhasHtml}
            </tbody>
        </table>`;

        const diferencaHtml =

        (item.diferenca !== null && item.diferenca !== undefined && item.diferenca !== "")

        ? `<span class="diferenca">Diferença: ${item.diferenca}</span>`

        : "";

        html += `

<div class="item${alertasItem ? " item-alerta" : ""}">

    <div class="item-topo">

        <div>

            <div class="sku">#${item.sku}</div>

            <div class="descricao">${etiquetaFormaAbast(item.sku, "abast abast-")}${item.descricao || "Sem descrição"}</div>

        </div>

        ${diferencaHtml}

    </div>

    ${enderecosHtml}

    <div class="apuracao" data-apuracao-sku="${item.sku}" style="display:none;">
        <span data-diff-sku="${item.sku}"></span>
    </div>

</div>

`;

    });

    html += `

<script>

function recalcularConferenciaImpressao(sku){

    const inputs =
    document.querySelectorAll('.input-encontrada[data-sku="' + sku + '"]');

    let totalSistemaUn = 0;
    let totalEncontradoUn = 0;
    let algumPreenchido = false;

    inputs.forEach(function(inp){

        const sistemaComparacao = Number(inp.dataset.sistema) || 0;
        const sistemaUn = Number(inp.dataset.sistemaUn) || 0;

        totalSistemaUn += sistemaUn;

        const valorDigitado = inp.value.trim();

        const linha = inp.closest("tr");

        if(valorDigitado !== ""){

            algumPreenchido = true;

            const encontrado = Number(valorDigitado) || 0;

            const embalagem = Number(inp.dataset.embalagem) || 1;

            const encontradoUn =
            inp.dataset.unidade === "CX" ? encontrado * embalagem : encontrado;

            totalEncontradoUn += encontradoUn;

            if(inp.dataset.semSistema === "true"){

                // Apanha não tem qtd. de sistema pra comparar —
                // só registra o que foi encontrado, sem marcar
                // como confere/divergente
                linha.classList.remove("confere","divergente");

            }else if(encontrado === sistemaComparacao){
                linha.classList.remove("divergente");
                linha.classList.add("confere");
            }else{
                linha.classList.remove("confere");
                linha.classList.add("divergente");
            }

        }else{

            linha.classList.remove("confere","divergente");

        }

    });

    const apuracaoEl =
    document.querySelector('[data-apuracao-sku="' + sku + '"]');

    const diffEl =
    document.querySelector('[data-diff-sku="' + sku + '"]');

    if(!apuracaoEl || !diffEl) return;

    if(!algumPreenchido){

        apuracaoEl.style.display = "none";

        return;

    }

    apuracaoEl.style.display = "flex";

    const diferencaApurada = totalEncontradoUn - totalSistemaUn;

    diffEl.textContent =
    "Diferença apurada: " + (diferencaApurada > 0 ? "+" : "") + diferencaApurada + " un.";

}

document.addEventListener("input", function(e){

    if(e.target.classList && e.target.classList.contains("input-encontrada")){

        recalcularConferenciaImpressao(e.target.dataset.sku);

    }

});

<\/script>

</body>

</html>

`;

    html = html.replace(
        "__AVISO_VALIDADE__",
        alertasValidade
        ? `<div class="aviso-validade"><b>⚠ ${alertasValidade} ${alertasValidade === 1 ? "endereço" : "endereços"} com validade em até ${IC_DIAS_ALERTA_VALIDADE} dias</b> (ou já vencido) a partir de ${new Date().toLocaleDateString("pt-BR")} — marcados em vermelho.</div>`
        : ""
    );

    janela.document.open();

    janela.document.write(html);

    janela.document.close();

    janela.focus();

}

// =====================================
// IMPRIMIR — RELATÓRIO FINANCEIRO
// Tabela só com valores (sem endereço/contagem),
// pensada pra gestão: totais no topo + listagem
// de todos os itens ordenada pelo filtro ativo
// =====================================

function imprimirFinanceiro(){

    if(!compExcelPermiteExportar()) return;

    const dados = obterFiltrado();

    if(!dados.length){

        alert(
            "Nenhum item pra imprimir com os filtros atuais."
        );

        return;

    }

    const janela = window.open("", "_blank");

    if(!janela){

        alert("Permita pop-ups para este site.");

        return;

    }

    const itensComValor =
    dados.filter(x=>
        typeof x.valorDivergencia === "number" &&
        !isNaN(x.valorDivergencia)
    );

    const valorGanho =
    itensComValor
    .filter(x=>x.valorDivergencia > 0)
    .reduce((s,x)=>s + x.valorDivergencia, 0);

    const valorPerda =
    itensComValor
    .filter(x=>x.valorDivergencia < 0)
    .reduce((s,x)=>s + Math.abs(x.valorDivergencia), 0);

    const valorAbsoluto = valorGanho + valorPerda;

    const valorLiquido = valorGanho - valorPerda;

    const itensSemValor = dados.length - itensComValor.length;

    const linhasTabela =
    dados.map(item=>{

        const temValor =
        typeof item.valorDivergencia === "number" && !isNaN(item.valorDivergencia);

        const classeLinha =
        temValor
        ? (item.valorDivergencia >= 0 ? "ganho" : "perda")
        : "";

        const valorUnitarioTexto =
        typeof item.valorUnitario === "number" && !isNaN(item.valorUnitario)
        ? formatarMoeda(item.valorUnitario)
        : "—";

        const impactoTexto =
        temValor
        ? formatarMoeda(item.valorDivergencia)
        : "—";

        return `
        <tr class="${classeLinha}">
            <td class="tag">#${item.sku}</td>
            <td>${etiquetaFormaAbast(item.sku, "abast abast-")}${item.descricao || "Sem descrição"}</td>
            <td class="centro">${item.diferenca ?? "—"}</td>
            <td class="centro">${valorUnitarioTexto}</td>
            <td class="centro valor">${impactoTexto}</td>
        </tr>`;

    }).join("");

    const html = `
<!DOCTYPE html>
<html lang="pt-BR">

<head>

<meta charset="UTF-8">

<title>Relatório Financeiro — CD x Comercial</title>

<style>

@page{

    size:A4 landscape;

    margin:10mm;

}

*{

    box-sizing:border-box;

}

body{

    font-family:Arial,Helvetica,sans-serif;

    color:#222;

    margin:0;

}

h1{

    margin:0 0 4px 0;

    text-align:center;

    color:#1e3a8a;

    font-size:18px;

}

.info{

    display:flex;

    justify-content:space-between;

    margin-bottom:14px;

    font-size:12px;

}

.resumo{

    display:grid;

    grid-template-columns:repeat(4,1fr);

    gap:10px;

    margin-bottom:18px;

}

.resumo-card{

    border:1px solid #d9d9d9;

    border-radius:8px;

    padding:10px 12px;

    border-left:4px solid #2E63A8;

}

.resumo-card.ganho{ border-left-color:#1E9E5C; }
.resumo-card.perda{ border-left-color:#D9333F; }
.resumo-card.liquido{ border-left-color:#E48B00; }

.resumo-label{

    font-size:9px;

    text-transform:uppercase;

    letter-spacing:.04em;

    color:#6b7280;

    margin-bottom:4px;

}

.resumo-valor{

    font-size:17px;

    font-weight:bold;

    color:#1e3a8a;

}

.resumo-card.ganho .resumo-valor{ color:#1E9E5C; }
.resumo-card.perda .resumo-valor{ color:#D9333F; }
.resumo-card.liquido .resumo-valor{ color:${valorLiquido >= 0 ? "#1E9E5C" : "#D9333F"}; }

.aviso{

    font-size:11px;

    color:#6b7280;

    margin-bottom:14px;

}

table.itens{

    width:100%;

    border-collapse:collapse;

    font-size:11px;

}

table.itens th{

    text-align:left;

    font-size:9px;

    text-transform:uppercase;

    letter-spacing:.03em;

    color:#6b7280;

    padding:6px 8px;

    border-bottom:2px solid #333;

}

table.itens th.centro{ text-align:center; }

table.itens td{

    padding:5px 8px;

    border-bottom:1px solid #eee;

}

table.itens td.tag{

    font-weight:bold;

    color:#1e3a8a;

    white-space:nowrap;

}

table.itens td.centro{ text-align:center; }

table.itens td.valor{ font-weight:bold; }

table.itens tr.ganho td.valor{ color:#1E9E5C; }
table.itens tr.perda td.valor{ color:#D9333F; }

table.itens tr{ page-break-inside:avoid; }

.toolbar{

    display:flex;

    justify-content:flex-end;

    margin-bottom:12px;

}

.btn-imprimir{

    background:#0E1B3D;

    color:#fff;

    border:none;

    padding:9px 18px;

    border-radius:6px;

    font-size:13px;

    font-weight:bold;

    font-family:inherit;

    cursor:pointer;

}

@media print{

    .toolbar{ display:none; }

    .resumo-card, table.itens{

        -webkit-print-color-adjust:exact;

        print-color-adjust:exact;

    }

}


.abast{
    display:inline-block;
    font-size:9px;
    font-weight:bold;
    padding:1px 6px;
    margin-right:4px;
    border-radius:8px;
    border:1px solid;
    white-space:nowrap;
    vertical-align:1px;
    -webkit-print-color-adjust:exact;
    print-color-adjust:exact;
}
.abast-interno{ background:#fcefdd; color:#b06e00; border-color:#e48b00; }
.abast-compra{ background:#e4ecf9; color:#2E63A8; border-color:#2E63A8; }
.abast-outro{ background:#f3f4f6; color:#555; border-color:#bbb; }
</style>

</head>

<body>

<div class="toolbar">
    <button class="btn-imprimir" onclick="window.print()">🖨️ Imprimir</button>
</div>

<h1>

💰 RELATÓRIO FINANCEIRO — DIVERGÊNCIAS DE ESTOQUE

</h1>

<div class="info">

<div>

<b>Data:</b> ${new Date().toLocaleString("pt-BR")}

</div>

<div>

<b>Total:</b> ${dados.length} itens

</div>

</div>

<div class="resumo">

    <div class="resumo-card ganho">
        <div class="resumo-label">Valor Ganho</div>
        <div class="resumo-valor">${formatarMoeda(valorGanho)}</div>
    </div>

    <div class="resumo-card perda">
        <div class="resumo-label">Valor Perda</div>
        <div class="resumo-valor">${formatarMoeda(valorPerda)}</div>
    </div>

    <div class="resumo-card">
        <div class="resumo-label">Impacto Total (Ganho + Perda)</div>
        <div class="resumo-valor">${formatarMoeda(valorAbsoluto)}</div>
    </div>

    <div class="resumo-card liquido">
        <div class="resumo-label">Saldo Líquido (Ganho - Perda)</div>
        <div class="resumo-valor">${formatarMoeda(valorLiquido)}</div>
    </div>

</div>

${itensSemValor > 0 ? `<div class="aviso">⚠️ ${itensSemValor} item(ns) sem valor unitário cadastrado — aparecem com "—" na coluna de impacto.</div>` : ""}

<table class="itens">
    <thead>
        <tr>
            <th>SKU</th>
            <th>Descrição</th>
            <th class="centro">Diferença</th>
            <th class="centro">Valor Unitário</th>
            <th class="centro">Impacto (R$)</th>
        </tr>
    </thead>
    <tbody>
        ${linhasTabela}
    </tbody>
</table>

</body>

</html>

`;

    janela.document.open();

    janela.document.write(html);

    janela.document.close();

    janela.focus();

}

// =====================================
// GERAR IMAGEM PARA WHATSAPP
// =====================================

function obterResumoFiltrosAtivos(){

    const partes = [];

    if(compFiltroSkuExcel !== null){
        partes.push("Excel: " + compFiltroSkuExcel.size.toLocaleString("pt-BR") + " SKUs importados");
    }

    const skusFiltro =
    obterSkusFiltroAtual();

    if(skusFiltro.length){

        partes.push(
            skusFiltro.length <= 3
            ? `SKU: ${skusFiltro.map(s => "#" + s).join(", ")}`
            : `SKU: ${skusFiltro.length} selecionados`
        );

    }

    const qtdFiltro =
    document
    .getElementById("filtroQtdPulmoes")
    ?.value
    .trim();

    if(qtdFiltro){

        partes.push(`Nº de pulmões: ${qtdFiltro}`);

    }

    const ruasRotulos =
    obterRotulosRuasFiltroAtual();

    if(ruasRotulos.length){

        partes.push(`Rua: ${ruasRotulos.join(", ")}`);

    }

    const tipoValor =
    document
    .getElementById("filtroTipoValor")
    ?.value;

    if(tipoValor && tipoValor !== "todos"){

        partes.push(
            tipoValor === "ganho"
            ? "Somente Ganho"
            : "Somente Perda"
        );

    }

    const formaFiltro =
    document
    .getElementById("filtroFormaAbast")
    ?.value;

    if(formaFiltro && formaFiltro !== "todos" && mapaFormaAbast){

        const nomesForma = {
            interno: "Interno CD (Inversa)",
            compra: "Compra Entrega (Depósito)",
            outro: "Outras formas de abastecimento",
            sem: "Sem forma de abastecimento"
        };

        partes.push(nomesForma[formaFiltro] || formaFiltro);

    }

    const depositosResumo =
    obterDepositosFiltroAtual();

    if(depositosResumo){

        partes.push(
            `Depósito: ${Array.from(depositosResumo).map(nomeDeposito).join(", ")}`
        );

    }

    const pavilhoesFiltro =
    obterPavilhoesFiltroAtual();

    if(pavilhoesFiltro.length){

        partes.push(`Pavilhão: ${pavilhoesFiltro.join(", ")}`);

    }

    return partes.length
    ? partes.join(" · ")
    : "Nenhum filtro ativo — base completa";

}


// =====================================
// RELATÓRIOS EXECUTIVOS (WHATSAPP)
// Divididos em dois relatórios independentes:
//   - Operacional: volume de itens, apanha/pulmão,
//     distribuição por nº de pulmões
//   - Financeiro: impacto em R$ das divergências,
//     cobertura de valor unitário, maiores ganhos/perdas
// Cada um pode ser gerado com a base completa ou só
// com o que está passando pelos filtros da tela.
// =====================================

function formatarMoedaRelatorio(v){

    return (v || 0).toLocaleString(
        "pt-BR",
        {style:"currency",currency:"BRL"}
    );

}

function linhaRelatorio(label, valor, classeExtra){

    return `
    <div class="ri-dist-linha">
        <span class="ri-dist-label">${label}</span>
        <span class="ri-dist-valor ${classeExtra || ""}">${valor}</span>
    </div>
    `;

}

function cabecalhoRelatorio(titulo, resumoFiltro){

    const agora =
    new Date().toLocaleString("pt-BR");

    return `
    <div class="ri-cabecalho">

        <div class="ri-titulo">
            ${titulo}
        </div>

        <div class="ri-faixa"></div>

        <div class="ri-data">
            ${agora}
        </div>

        ${resumoFiltro ? `<div class="ri-filtro-ativo">🔎 ${resumoFiltro}</div>` : ""}

    </div>
    `;

}

// =====================================
// RELATÓRIO OPERACIONAL
// =====================================

function montarRelatorioOperacional(dadosBase = resultado, resumoFiltro = null){

    const container =
    document.getElementById("relatorioImagem");

    const total = dadosBase.length;

    const semApanha =
    dadosBase.filter(x=>!x.enderecoApanha).length;

    const semPulmao =
    dadosBase.filter(x=>x.qtdPulmoes===0).length;

    const totalPulmoes =
    dadosBase.reduce((s,x)=>s+x.qtdPulmoes,0);

    const umPulmao =
    dadosBase.filter(x=>x.qtdPulmoes===1).length;

    const doisPulmoes =
    dadosBase.filter(x=>x.qtdPulmoes===2).length;

    const tresPulmoes =
    dadosBase.filter(x=>x.qtdPulmoes===3).length;

    const quatroOuMais =
    dadosBase.filter(x=>x.qtdPulmoes>=4).length;

    container.innerHTML = `

    ${cabecalhoRelatorio("📊 Relatório Operacional — Comparativo de Estoque", resumoFiltro)}

    <div class="ri-kpis">

        <div class="ri-kpi">
            <div class="ri-kpi-label">Total de Itens</div>
            <div class="ri-kpi-valor">${total}</div>
        </div>

        <div class="ri-kpi">
            <div class="ri-kpi-label">Sem Apanha</div>
            <div class="ri-kpi-valor">${semApanha}</div>
        </div>

        <div class="ri-kpi">
            <div class="ri-kpi-label">Sem Pulmão</div>
            <div class="ri-kpi-valor">${semPulmao}</div>
        </div>

        <div class="ri-kpi">
            <div class="ri-kpi-label">Total de Pulmões</div>
            <div class="ri-kpi-valor">${totalPulmoes}</div>
        </div>

    </div>

    <div class="ri-secao-titulo">
        Distribuição por Nº de Pulmões
    </div>

    <div class="ri-distribuicao">

        ${linhaRelatorio("Itens com 1 pulmão", umPulmao)}
        ${linhaRelatorio("Itens com 2 pulmões", doisPulmoes)}
        ${linhaRelatorio("Itens com 3 pulmões", tresPulmoes)}
        ${linhaRelatorio("Itens com 4 ou mais pulmões", quatroOuMais)}
        ${linhaRelatorio("Itens sem pulmão", semPulmao)}
        ${linhaRelatorio("Itens sem apanha", semApanha)}

    </div>

    <div class="ri-rodape">
        Gerado pelo Comparativo de Estoque CD x Comercial
    </div>

    `;

}

// =====================================
// RELATÓRIO FINANCEIRO
// =====================================

function montarRelatorioFinanceiro(dadosBase = resultado, resumoFiltro = null){

    const container =
    document.getElementById("relatorioImagem");

    const total = dadosBase.length;

    const itensComValor =
    dadosBase.filter(x=>
        typeof x.valorDivergencia === "number" &&
        !isNaN(x.valorDivergencia)
    );

    const itensGanho =
    itensComValor.filter(x=>x.valorDivergencia > 0);

    const itensPerda =
    itensComValor.filter(x=>x.valorDivergencia < 0);

    const valorGanho =
    itensGanho.reduce((s,x)=>s + x.valorDivergencia, 0);

    const valorPerda =
    itensPerda.reduce((s,x)=>s + Math.abs(x.valorDivergencia), 0);

    // impacto total: ganho + perda somados, sem
    // compensar um lado com o outro

    const valorAbsoluto =
    valorGanho + valorPerda;

    const valorLiquido =
    valorGanho - valorPerda;

    const impactoMedioPorItem =
    itensComValor.length
    ? valorAbsoluto / itensComValor.length
    : 0;

    const itensSemValor =
    total - itensComValor.length;

    const coberturaValores =
    total
    ? Math.round((itensComValor.length / total) * 100)
    : 0;

    const valorGanhoFormatado = formatarMoedaRelatorio(valorGanho);
    const valorPerdaFormatado = formatarMoedaRelatorio(valorPerda);
    const valorAbsolutoFormatado = formatarMoedaRelatorio(valorAbsoluto);
    const valorLiquidoFormatado = formatarMoedaRelatorio(valorLiquido);
    const impactoMedioFormatado = formatarMoedaRelatorio(impactoMedioPorItem);

    function itemCard(item, tipo){

        const impactoFormatado =
        formatarMoedaRelatorio(item.valorDivergencia);

        const valorUnitarioFormatado =
        typeof item.valorUnitario === "number" && !isNaN(item.valorUnitario)
        ? formatarMoedaRelatorio(item.valorUnitario)
        : "—";

        return `
        <div class="ri-item ${tipo === "ganho" ? "ri-item--ok" : "ri-item--critico"}">
            <div class="ri-item-topo">
                <span class="ri-item-sku">#${item.sku} — ${etiquetaFormaAbast(item.sku)}${item.descricao || "Sem descrição"}</span>
                <span class="ri-item-diferenca ${tipo === "ganho" ? "ri-dist-valor--ganho" : "ri-dist-valor--perda"}">${impactoFormatado}</span>
            </div>
            <div class="ri-item-linha">
                <b>Diferença:</b> ${item.diferenca ?? "—"}
                &nbsp;·&nbsp;
                <b>Valor Unit.:</b> ${valorUnitarioFormatado}
                &nbsp;·&nbsp;
                <b>Pulmões:</b> ${item.qtdPulmoes}
            </div>
        </div>
        `;

    }

    const top5Ganho =
    itensGanho
    .slice()
    .sort((a,b)=>b.valorDivergencia - a.valorDivergencia)
    .slice(0,5);

    const top5Perda =
    itensPerda
    .slice()
    .sort((a,b)=>a.valorDivergencia - b.valorDivergencia)
    .slice(0,5);

    const top5GanhoHtml =
    top5Ganho.length
    ? top5Ganho.map(item=>itemCard(item,"ganho")).join("")
    : `<div class="ri-item-linha" style="padding:6px 2px;">Nenhum item com ganho calculado.</div>`;

    const top5PerdaHtml =
    top5Perda.length
    ? top5Perda.map(item=>itemCard(item,"perda")).join("")
    : `<div class="ri-item-linha" style="padding:6px 2px;">Nenhum item com perda calculada.</div>`;

    container.innerHTML = `

    ${cabecalhoRelatorio("💰 Relatório Financeiro — Comparativo de Estoque", resumoFiltro)}

    <div class="ri-kpis">

        <div class="ri-kpi" style="border-left-color:var(--green);">
            <div class="ri-kpi-label">Valor Ganho</div>
            <div class="ri-kpi-valor" style="color:var(--green);">${valorGanhoFormatado}</div>
        </div>

        <div class="ri-kpi" style="border-left-color:var(--red);">
            <div class="ri-kpi-label">Valor Perda</div>
            <div class="ri-kpi-valor" style="color:var(--red);">${valorPerdaFormatado}</div>
        </div>

        <div class="ri-kpi" style="border-left-color:var(--blue);">
            <div class="ri-kpi-label">Impacto Total (Ganho + Perda)</div>
            <div class="ri-kpi-valor" style="color:var(--blue);">${valorAbsolutoFormatado}</div>
        </div>

        <div class="ri-kpi" style="border-left-color:var(--amber);">
            <div class="ri-kpi-label">Saldo Líquido (Ganho - Perda)</div>
            <div class="ri-kpi-valor" style="color:${valorLiquido >= 0 ? "var(--green)" : "var(--red)"};">${valorLiquidoFormatado}</div>
        </div>

    </div>

    <div class="ri-distribuicao" style="margin-bottom:26px;">

        ${linhaRelatorio("Itens com ganho (divergência positiva)", `${itensGanho.length} itens`, "ri-dist-valor--ganho")}
        ${linhaRelatorio("Itens com perda (divergência negativa)", `${itensPerda.length} itens`, "ri-dist-valor--perda")}
        ${linhaRelatorio("Impacto médio por item (com valor)", impactoMedioFormatado)}
        ${linhaRelatorio("Cobertura de valor unitário", `${itensComValor.length} de ${total} itens (${coberturaValores}%)`)}
        ${itensSemValor > 0 ? linhaRelatorio("⚠️ Itens sem valor unitário cadastrado", `${itensSemValor} itens`, "ri-dist-valor--perda") : ""}

    </div>

    <div class="ri-secao-titulo">
        📈 Top 5 Maiores Ganhos
    </div>

    <div style="margin-bottom:26px;">
        ${top5GanhoHtml}
    </div>

    <div class="ri-secao-titulo">
        📉 Top 5 Maiores Perdas
    </div>

    <div style="margin-bottom:26px;">
        ${top5PerdaHtml}
    </div>

    <div class="ri-rodape">
        Gerado pelo Comparativo de Estoque CD x Comercial
    </div>

    `;

}

// =====================================
// GERAÇÃO DA IMAGEM (comum aos dois
// relatórios) — monta o HTML certo, tira
// o print com html2canvas e copia pro
// clipboard (ou baixa, se o navegador
// não deixar copiar direto)
// =====================================

const RELATORIOS_MONTADORES = {
    operacional: montarRelatorioOperacional,
    financeiro: montarRelatorioFinanceiro
};

const RELATORIOS_NOME_ARQUIVO = {
    operacional: "comparativo_estoque_operacional",
    financeiro: "comparativo_estoque_financeiro"
};

async function gerarRelatorioImagem(tipo, filtrado){

    if(filtrado && !compExcelPermiteExportar()) return;

    const montador = RELATORIOS_MONTADORES[tipo];

    if(!montador){
        console.error("Tipo de relatório inválido:", tipo);
        return;
    }

    const dadosBase =
    filtrado ? obterFiltrado() : resultado;

    if(!dadosBase.length){

        alert(
            filtrado
            ? "Nenhum item pra gerar relatório com os filtros atuais."
            : "Processe os arquivos primeiro."
        );

        return;

    }

    montador(
        dadosBase,
        filtrado ? obterResumoFiltrosAtivos() : null
    );

    if(document.fonts && document.fonts.ready){

        await document.fonts.ready;

    }

    const elemento =
    document.getElementById("relatorioImagem");

    let canvas;

    try{

        canvas = await html2canvas(elemento, {

            backgroundColor: "#EEF1F8",

            scale: 2

        });

    }

    catch(erro){

        console.error(erro);

        alert(
            "Não consegui gerar a imagem. Veja o console (F12) pra detalhes."
        );

        return;

    }

    canvas.toBlob(async blob=>{

        if(!blob){

            alert("Falha ao gerar a imagem.");

            return;

        }

        try{

            await navigator.clipboard.write([

                new ClipboardItem({
                    "image/png": blob
                })

            ]);

            alert(
                "✅ Imagem copiada! Agora é só abrir a conversa no WhatsApp e colar (Ctrl+V)."
            );

        }

        catch(erro){

            console.error(erro);

            const link = document.createElement("a");

            link.href = URL.createObjectURL(blob);

            const sufixo = filtrado ? "_filtrado" : "";

            link.download =
            `${RELATORIOS_NOME_ARQUIVO[tipo]}${sufixo}_${new Date().toISOString().slice(0,10)}.png`;

            link.click();

            alert(
                "Seu navegador não permitiu copiar direto pro clipboard, então baixei a imagem — é só anexar ela no WhatsApp."
            );

        }

    }, "image/png");

}

// Atualiza apenas a sinalização visual de arquivos selecionados/sincronizados.
// Os handlers originais de upload e sincronização permanecem responsáveis pelos dados.
window.addEventListener("load", ()=>{
    for(const nome of document.querySelectorAll(".upload-nome")){
        const box = nome.closest(".upload-box");
        if(!box) continue;
        const atualizar = ()=>{
            const texto = nome.textContent.trim();
            box.classList.toggle("is-ready", !!texto && !/^nenhum arquivo/i.test(texto));
            nome.title = texto;
        };
        atualizar();
        const observer = new MutationObserver(atualizar);
        observer.observe(nome,{childList:true,characterData:true,subtree:true});
    }
});
