// =====================================================
// =====================================================
// INVENTÁRIO CÍCLICO
//
// "Relatório dentro do relatório": mesma console do
// Comparativo de Estoque, view própria (ver trocarView()
// em script.js). Reaproveita 100% dos helpers globais já
// existentes no script.js: lerTXT(), detectarColuna(),
// normalizarCodigo(), obterPavilhao(), PAVILHOES,
// mostrarLoading()/ocultarLoading().
//
// Entrada: dois TXT do WMS (Velox/Consinco), ambos
// ; delimitado, ISO-8859-1:
//   - Estoque Pulmão:
//     CODDEPOSITO;CODRUA;NROPREDIO;NROAPARTAMENTO;
//     NROSALA;SEQPRODUTO;DESCRICAO;ESPECIEENDERECO;STATUS
//     (uma linha por ENDEREÇO de pulmão, ocupado ou não)
//   - Ruas Fixas:
//     ENDER;SEQPRODUTO;DESCCOMPLETA
//     (ENDER = "DEP.RUA.PREDIO.APTO.SALA", uma linha por
//     endereço FIXO de picking/apanha)
//
//   - Forma de Abastecimento (opcional):
//     Código Produto;Produto : Forma de Abastecimento;...
//     (a forma vem depois do último " : " da descrição)
//     Regra: Interno pelo CD  -> "Interno CD"     = Inversa
//            Compra Entrega   -> "Compra Entrega" = Depósito
//
// Fluxo: seleciona depósito(s) -> rua(s) daquele(s)
// depósito(s) -> imprime folha de contagem
// em branco (sem valores do sistema pra conferir, só
// endereço + produto esperado) pra picking OU pulmão.
// =====================================================
// =====================================================

let icDadosPulmao = [];
let icDadosRuasFixas = [];
let icRuasDisponiveis = []; // [{chave:"4|26", deposito:"4", codigo:"26", pavilhao:"Perecível"}, ...]
let icDepositosDisponiveis = []; // ["1","2","3","4"]

// Nome de exibição de cada depósito. A LISTA de depósitos e de
// ruas de cada um NÃO é fixa: sai sempre das consultas 34
// (Estoque Pulmão, coluna CODDEPOSITO) e 25 (Ruas Fixas, 1º
// pedaço do ENDER). Depósito novo aparece sozinho no filtro;
// aqui só se dá um nome amigável a ele (opcional).
const IC_NOMES_DEPOSITO = {
    "4": "Perecível"
};

function icNomeDeposito(codigo){

    if(!codigo) return "Sem depósito";

    const nome = IC_NOMES_DEPOSITO[codigo];

    return nome
    ? `Depósito ${codigo} · ${nome}`
    : `Depósito ${codigo}`;

}

function icChaveRua(deposito, rua){

    return `${deposito}|${rua}`;

}

// Mapa SKU -> { dun:[{cod,qtd}], ean:[{cod,qtd}] } (opcional).
// Vem do TXT "Dun e Ean" (SEQPRODUTO;DESCCOMPLETA;QTDEMBALAGEM;
// CODIGO_BARRAS;TIPO_CODIGO). null = arquivo não carregado, e a
// folha de contagem sai sem as colunas DUN/EAN.
let icMapaDunEan = null;

// Mapa SKU -> { tipo:"interno"|"compra"|"outro", rotulo, regra, original }
// Vem do TXT "Forma de Abastecimento". null = arquivo não carregado,
// e a descrição sai sem a etiqueta de abastecimento.
let icMapaFormaAbast = null;

// Mapa "RUA.PREDIO.APTO.SALA" -> SEQENDEREÇO (opcional).
// Vem da mesma Posição de Endereços do Comparativo (upload
// próprio aqui ou, se não enviado, a que já foi processada
// no Comparativo). null = sem SEQENDEREÇO na impressão.
let icMapaSeqEndereco = null;

function icSeqEndereco(item){

    if(!icMapaSeqEndereco) return "";

    return icMapaSeqEndereco.get(
        chaveEndereco(item.rua, item.predio, item.apto, item.sala)
    ) || "";

}

// =====================================
// VALIDADE (DTVALIDADE da Posição de Endereços)
// Mapa "RUA.PREDIO.APTO.SALA" -> Date (a validade mais
// próxima do endereço). null = sem validade na impressão.
// Alerta na folha quando faltam IC_DIAS_ALERTA_VALIDADE
// dias ou menos (ou já venceu) na data de impressão.
// =====================================

const IC_DIAS_ALERTA_VALIDADE = 20;

let icMapaValidade = null;

// "2028-02-02-00.00.00.000000", "2028-02-02", "02/02/2028"
function icParseDataValidade(valor){

    const t = String(valor ?? "").trim();

    if(!t) return null;

    let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    let ano, mes, dia;

    if(m){ ano = +m[1]; mes = +m[2]; dia = +m[3]; }
    else{

        m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);

        if(!m) return null;

        dia = +m[1]; mes = +m[2]; ano = +m[3];

        if(ano < 100) ano += 2000;

    }

    // datas "vazias" do WMS (1900-01-01, 9999-12-31...) não contam
    if(ano < 2000 || ano > 2200 || mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;

    return new Date(ano, mes - 1, dia);

}

// Coluna DTVALIDADE da Posição de Endereços (também usada
// pelo Comparativo de Estoque, em script.js)
function icDetectarColunaValidade(linhas){

    if(!linhas?.[0]) return null;

    return (
        detectarColuna(linhas[0], ["dtvalidade","dt_validade","datavalidade","data validade","dtvalid"]) ||
        Object.keys(linhas[0]).find(k => normalizarCabecalho(k).includes("validade")) ||
        null
    );

}

// Validade de UMA data já lida: { data, dias, alerta } ou null
function icStatusValidade(data, hoje){

    if(!data) return null;

    const dias = icDiasParaVencer(data, hoje);

    return { data, dias, alerta: dias <= IC_DIAS_ALERTA_VALIDADE };

}

function icMontarMapaValidade(linhas){

    if(!linhas?.length) return null;

    const col = icDetectarColunaValidade(linhas);

    if(!col){

        console.warn(
            "Coluna DTVALIDADE não encontrada na Posição de Endereços — a folha sai sem validade. Colunas:",
            Object.keys(linhas[0])
        );

        return null;

    }

    const mapa = new Map();

    linhas.forEach(p=>{

        const data = icParseDataValidade(p[col]);

        if(!data) return;

        const chave =
        chaveEndereco(p.CODRUA, p.NROPREDIO, p.NROAPARTAMENTO, p.NROSALA);

        const atual = mapa.get(chave);

        // mais de um lote no endereço: vale o que vence primeiro
        if(!atual || data < atual) mapa.set(chave, data);

    });

    return mapa.size ? mapa : null;

}

// dias entre hoje (data da impressão) e a validade
function icDiasParaVencer(data, hoje){

    return Math.round((data - hoje) / 86400000);

}

function icFormatarData(data){

    return data.toLocaleDateString("pt-BR", {day:"2-digit", month:"2-digit", year:"2-digit"});

}

// { data, dias, alerta } ou null
function icValidadeDoItem(item, hoje){

    if(!icMapaValidade) return null;

    const data = icMapaValidade.get(
        chaveEndereco(item.rua, item.predio, item.apto, item.sala)
    );

    return icStatusValidade(data, hoje);

}

// linha discreta abaixo do endereço; vira etiqueta vermelha no alerta
function htmlValidade(v){

    if(!v) return "";

    if(!v.alerta){

        return `<div class="val">Val. ${icFormatarData(v.data)}</div>`;

    }

    const prazo =
    v.dias < 0 ? `vencido há ${-v.dias} ${-v.dias === 1 ? "dia" : "dias"}`
    : v.dias === 0 ? "vence hoje"
    : `${v.dias} ${v.dias === 1 ? "dia" : "dias"}`;

    return `<div class="val val-alerta">⚠ Val. ${icFormatarData(v.data)} · ${prazo}</div>`;

}

function icHojeMeiaNoite(){

    const h = new Date();

    return new Date(h.getFullYear(), h.getMonth(), h.getDate());

}

// chave comparável entre arquivos (sem espaços e sem zeros à esquerda)
function icChaveSku(valor){

    return String(valor ?? "").trim().replace(/^0+(?=\d)/, "");

}

// =====================================
// FILTRO OPCIONAL DE PRODUTOS POR EXCEL
// =====================================

// null = sem filtro; Set = somente os SKUs importados.
let icFiltroSkuExcel = null;
let icNomeFiltroExcel = "";
let icExcelEstado = "inativo";
let icExcelLeitura = 0;
let icInventarioProcessado = false;

const IC_CABECALHOS_EXCEL = new Set([
    "codigo", "sku", "seqproduto", "seqprod", "codproduto",
    "codigoproduto", "codigodoproduto", "coddoproduto", "codprod", "codigoprod",
    "codigodesku", "codigosku", "produtocodigo", "produtocod",
    "produtoseqproduto", "cod", "codigodoitem", "codigoitem",
    "itemcodigo", "itemcod", "coditem", "codigomaterial"
]);

function icCodigoExcel(valor){
    if(typeof valor === "number"){
        return Number.isSafeInteger(valor) && valor > 0 ? String(valor) : "";
    }
    if(typeof valor !== "string") return "";
    const texto = valor.trim().replace(/[.,]0+$/, "");
    if(!/^\d+$/.test(texto)) return "";
    const sku = icChaveSku(texto);
    return sku === "0" ? "" : sku;
}

// Escolhe a primeira aba com um cabeçalho de código reconhecido.
// Também aceita uma aba contendo somente uma coluna de códigos, sem cabeçalho.
function icExtrairSkusExcel(arquivo){
    let alternativa = null;
    for(const aba of arquivo.SheetNames){
        const linhas = XLSX.utils.sheet_to_json(arquivo.Sheets[aba], {
            header: 1, raw: true, defval: "", blankrows: false
        });
        if(!linhas.length) continue;
        for(let i = 0; i < Math.min(linhas.length, 30); i++){
            const col = linhas[i].findIndex(v => IC_CABECALHOS_EXCEL.has(normalizarCabecalho(v)));
            if(col < 0) continue;
            const skus = new Set(linhas.slice(i + 1).map(l => icCodigoExcel(l[col])).filter(Boolean));
            if(!skus.size) throw new Error("A coluna de códigos não contém SKUs válidos.");
            return { skus, aba };
        }
        const preenchidas = linhas.map(l => l.map((v, col) => ({v, col})).filter(c => String(c.v ?? "").trim() !== ""));
        if(!alternativa && preenchidas.every(l => l.length === 1 && l[0].col === preenchidas[0][0]?.col && icCodigoExcel(l[0].v))){
            alternativa = { skus: new Set(preenchidas.map(l => icCodigoExcel(l[0].v))), aba };
        }
    }
    if(alternativa) return alternativa;
    throw new Error("Coluna de códigos não encontrada. Use um cabeçalho Código, Código do Produto, SEQPRODUTO ou SKU.");
}

function icSkuPassaExcel(item){
    return icFiltroSkuExcel === null || icFiltroSkuExcel.has(icChaveSku(item.sku));
}

function icMostrarEstadoExcel(mensagem = ""){
    const status = document.getElementById("icStatusFiltroExcel");
    const limpar = document.getElementById("icLimparFiltroExcel");
    if(!status || !limpar) return;
    limpar.disabled = icExcelEstado === "inativo";
    status.classList.toggle("ic-excel-erro", icExcelEstado === "erro");
    if(mensagem){
        status.textContent = mensagem;
        return;
    }
    if(icFiltroSkuExcel === null){
        status.textContent = "Sem filtro Excel. Use uma coluna Código, SEQPRODUTO ou SKU.";
        return;
    }
    const passa = icPassaFiltros();
    const encontrados = new Set();
    const selecionados = new Set();
    for(const lista of [icDadosRuasFixas, icDadosPulmao]){
        for(const item of lista){
            if(!icSkuPassaExcel(item)) continue;
            const sku = icChaveSku(item.sku);
            encontrados.add(sku);
            if(passa(item)) selecionados.add(sku);
        }
    }
    const fmt = n => n.toLocaleString("pt-BR");
    status.textContent = icNomeFiltroExcel + " · " + fmt(icFiltroSkuExcel.size) + " SKUs únicos importados" +
        (!icInventarioProcessado ? " · Processe o inventário para localizar os endereços." :
        " · " + fmt(encontrados.size) + " encontrados no inventário · " + fmt(selecionados.size) +
        " nos filtros atuais · " + fmt(icFiltroSkuExcel.size - encontrados.size) + " não encontrados.");
}

async function icImportarFiltroExcel(arquivo){
    const leitura = ++icExcelLeitura;
    icExcelEstado = "lendo";
    icMostrarEstadoExcel("Lendo " + arquivo.name + "...");
    try{
        if(!/\.xlsx$/i.test(arquivo.name)) throw new Error("Selecione um arquivo .xlsx.");
        if(typeof XLSX === "undefined") throw new Error("Leitor Excel indisponível. Verifique a conexão e recarregue a página.");
        const bytes = await arquivo.arrayBuffer();
        if(leitura !== icExcelLeitura) return;
        const resultado = icExtrairSkusExcel(XLSX.read(bytes, {type:"array"}));
        icFiltroSkuExcel = resultado.skus;
        icNomeFiltroExcel = arquivo.name + " (" + resultado.aba + ")";
        icExcelEstado = "ativo";
        icAtualizarResumo();
    }catch(erro){
        if(leitura !== icExcelLeitura) return;
        icExcelEstado = "erro";
        icMostrarEstadoExcel("Não foi possível importar: " + erro.message + " Importe outro Excel ou clique em Limpar para liberar a impressão.");
    }
}

function icLimparFiltroExcel(){
    ++icExcelLeitura;
    icFiltroSkuExcel = null;
    icNomeFiltroExcel = "";
    icExcelEstado = "inativo";
    document.getElementById("icArquivoFiltroExcel").value = "";
    icAtualizarResumo();
}

function icExcelPermiteImprimir(){
    if(icExcelEstado === "lendo" || icExcelEstado === "erro"){
        alert("Aguarde a leitura do Excel ou corrija/limpe o filtro antes de imprimir.");
        return false;
    }
    return true;
}

document.getElementById("icEscolherFiltroExcel")?.addEventListener("click", ()=>{
    document.getElementById("icArquivoFiltroExcel").click();
});
document.getElementById("icArquivoFiltroExcel")?.addEventListener("change", function(){
    const arquivo = this.files[0];
    this.value = "";
    if(arquivo) icImportarFiltroExcel(arquivo);
});
document.getElementById("icLimparFiltroExcel")?.addEventListener("click", icLimparFiltroExcel);

// =====================================
// NOME DOS ARQUIVOS SELECIONADOS
// =====================================

document
.getElementById("icArquivoPulmao")
?.addEventListener("change", function(){

    const arquivo = this.files[0];

    document
    .getElementById("icNomePulmao")
    .innerText =
    arquivo
    ? arquivo.name
    : "Nenhum arquivo selecionado";

});

document
.getElementById("icArquivoRuasFixas")
?.addEventListener("change", function(){

    const arquivo = this.files[0];

    document
    .getElementById("icNomeRuasFixas")
    .innerText =
    arquivo
    ? arquivo.name
    : "Nenhum arquivo selecionado";

});

document
.getElementById("icArquivoDunEan")
?.addEventListener("change", function(){

    const arquivo = this.files[0];

    document
    .getElementById("icNomeDunEan")
    .innerText =
    arquivo
    ? arquivo.name
    : "Nenhum arquivo selecionado (opcional)";

});

document
.getElementById("icArquivoPosicoes")
?.addEventListener("change", function(){

    const arquivo = this.files[0];

    document
    .getElementById("icNomePosicoes")
    .innerText =
    arquivo
    ? arquivo.name
    : "Nenhum arquivo selecionado (opcional)";

});

document
.getElementById("icArquivoFormaAbast")
?.addEventListener("change", function(){

    const arquivo = this.files[0];

    document
    .getElementById("icNomeFormaAbast")
    .innerText =
    arquivo
    ? arquivo.name
    : "Nenhum arquivo selecionado (opcional)";

});

// =====================================
// PROCESSAMENTO
// =====================================

async function icProcessar(){

    try{

        const arquivoPulmao =
        document
        .getElementById("icArquivoPulmao")
        .files[0];

        const arquivoRuasFixas =
        document
        .getElementById("icArquivoRuasFixas")
        .files[0];

        if(!arquivoPulmao || !arquivoRuasFixas){

            alert(
                "Selecione os dois arquivos: Estoque Pulmão e Ruas Fixas."
            );

            return;

        }

        mostrarLoading();

        const brutoPulmao = await lerTXT(arquivoPulmao);
        const brutoRuasFixas = await lerTXT(arquivoRuasFixas);

        icDadosPulmao = icNormalizarPulmao(brutoPulmao);
        icDadosRuasFixas = icNormalizarRuasFixas(brutoRuasFixas);

        // DUN / EAN é opcional: sem o arquivo a folha sai como antes
        const arquivoDunEan =
        document
        .getElementById("icArquivoDunEan")
        ?.files[0];

        if(arquivoDunEan){

            icMapaDunEan =
            icNormalizarDunEan(await lerTXT(arquivoDunEan));

            const nomeDunEan =
            document.getElementById("icNomeDunEan");

            if(nomeDunEan && icMapaDunEan){

                nomeDunEan.innerText =
                `${arquivoDunEan.name} · ${icMapaDunEan.size.toLocaleString("pt-BR")} SKUs`;

            }

        }
        else{

            icMapaDunEan = null;

        }

        // Forma de Abastecimento também é opcional
        const arquivoFormaAbast =
        document
        .getElementById("icArquivoFormaAbast")
        ?.files[0];

        if(arquivoFormaAbast){

            icMapaFormaAbast =
            icNormalizarFormaAbast(await lerTXT(arquivoFormaAbast));

            const nomeFormaAbast =
            document.getElementById("icNomeFormaAbast");

            if(nomeFormaAbast && icMapaFormaAbast){

                let internos = 0;
                let compras = 0;

                icMapaFormaAbast.forEach(r=>{

                    if(r.tipo === "interno") internos++;
                    else if(r.tipo === "compra") compras++;

                });

                nomeFormaAbast.innerText =
                `${arquivoFormaAbast.name} · ${internos.toLocaleString("pt-BR")} Interno CD · ${compras.toLocaleString("pt-BR")} Compra Entrega`;

            }

        }
        else{

            icMapaFormaAbast = null;

        }

        // Posição de Endereços (SEQENDEREÇO) — opcional.
        // Sem upload aqui, reaproveita a posição já
        // processada no Comparativo (dadosPosicoes).
        const arquivoPosicoesIc =
        document
        .getElementById("icArquivoPosicoes")
        ?.files[0];

        const nomePosicoesIc =
        document.getElementById("icNomePosicoes");

        if(arquivoPosicoesIc){

            const brutoPosicoesIc = await lerTXT(arquivoPosicoesIc);

            icMapaSeqEndereco =
            montarMapaSeqEndereco(brutoPosicoesIc);

            icMapaValidade =
            icMontarMapaValidade(brutoPosicoesIc);

            if(nomePosicoesIc){

                nomePosicoesIc.innerText =
                (icMapaSeqEndereco
                ? `${arquivoPosicoesIc.name} · ${icMapaSeqEndereco.size.toLocaleString("pt-BR")} endereços`
                : `${arquivoPosicoesIc.name} · coluna SEQENDEREÇO não encontrada`) +
                (icMapaValidade
                ? ` · validade em ${icMapaValidade.size.toLocaleString("pt-BR")}`
                : " · sem DTVALIDADE");

            }

        }
        else if(typeof dadosPosicoes !== "undefined" && dadosPosicoes.length){

            icMapaSeqEndereco =
            montarMapaSeqEndereco(dadosPosicoes);

            icMapaValidade =
            icMontarMapaValidade(dadosPosicoes);

            if(nomePosicoesIc && (icMapaSeqEndereco || icMapaValidade)){

                nomePosicoesIc.innerText =
                `🔗 Reaproveitada do Comparativo · ${(icMapaSeqEndereco?.size ?? 0).toLocaleString("pt-BR")} endereços` +
                (icMapaValidade ? ` · validade em ${icMapaValidade.size.toLocaleString("pt-BR")}` : "");

            }

        }
        else{

            icMapaSeqEndereco = null;
            icMapaValidade = null;

        }

        console.log(
            "Inventário Cíclico — Estoque Pulmão:",
            icDadosPulmao.length,
            "| Ruas Fixas:",
            icDadosRuasFixas.length
        );

        icInventarioProcessado = true;
        icMontarListaDeRuas();
        icPopularFiltroDeposito();
        icPopularFiltroRua();
        icAtualizarResumo();

        ocultarLoading();

    }
    catch(erro){

        console.error(erro);

        ocultarLoading();

        alert(
            "Erro ao processar os arquivos do Inventário Cíclico:\n\n" +
            erro.message +
            "\n\n(detalhe técnico no console, F12)"
        );

    }

}

// =====================================
// NORMALIZAÇÃO DOS DADOS
// =====================================

function icNormalizarPulmao(linhas){

    if(!linhas.length) return [];

    const colDeposito =
    detectarColuna(linhas[0], ["coddeposito","deposito","depósito"]);

    const colRua =
    detectarColuna(linhas[0], ["codrua"]);

    const colPredio =
    detectarColuna(linhas[0], ["nropredio"]);

    const colApto =
    detectarColuna(linhas[0], ["nroapartamento"]);

    const colSala =
    detectarColuna(linhas[0], ["nrosala"]);

    const colSeq =
    detectarColuna(linhas[0], ["seqproduto","codigo","código","sku"]);

    const colDesc =
    detectarColuna(linhas[0], ["descricao","descrição","desccompleta","produto"]);

    const colEspecie =
    detectarColuna(linhas[0], ["especieendereco","especie_end","especie","espécie"]);

    const colStatus =
    detectarColuna(linhas[0], ["status"]);

    if(!colDeposito){

        console.warn(
            "Consulta 34 (Estoque Pulmão) sem coluna CODDEPOSITO — os pulmões ficam como \"Sem depósito\". Colunas:",
            Object.keys(linhas[0])
        );

    }

    if(!colRua){

        alert(
            "Não consegui identificar a coluna CODRUA no arquivo de Estoque Pulmão. Abra o console (F12) e confira as colunas."
        );

        console.log("Colunas Estoque Pulmão:", Object.keys(linhas[0]));

        return [];

    }

    return linhas
    .map(l=>({

        deposito: icChaveSku(colDeposito ? l[colDeposito] : ""),

        rua: String(l[colRua] ?? "").trim(),

        predio: String(colPredio ? (l[colPredio] ?? "") : "").trim(),

        apto: String(colApto ? (l[colApto] ?? "") : "").trim(),

        sala: String(colSala ? (l[colSala] ?? "") : "").trim(),

        sku: normalizarCodigo(colSeq ? l[colSeq] : ""),

        descricao: String(colDesc ? (l[colDesc] ?? "") : "").trim(),

        especie: String(colEspecie ? (l[colEspecie] ?? "") : "").trim(),

        status: String(colStatus ? (l[colStatus] ?? "") : "").trim()

    }))
    .filter(l=> l.rua !== "")
    // Endereços com status INATIVO não entram no inventário
    // (não aparecem na lista de ruas, KPIs nem na impressão)
    .filter(l=> !icStatusEhInativo(l.status));

}

// Aceita "Inativo", "INATIVO", "Inativa", " inativo " etc.
function icStatusEhInativo(status){

    return String(status ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .startsWith("inativ");

}

function icNormalizarRuasFixas(linhas){

    if(!linhas.length) return [];

    const colEnder =
    detectarColuna(linhas[0], ["ender","endereco","endereço"]);

    const colSeq =
    detectarColuna(linhas[0], ["seqproduto","codigo","código","sku"]);

    const colDesc =
    detectarColuna(linhas[0], ["desccompleta","descricao","descrição","produto"]);

    if(!colEnder){

        alert(
            "Não consegui identificar a coluna ENDER no arquivo de Ruas Fixas. Abra o console (F12) e confira as colunas."
        );

        console.log("Colunas Ruas Fixas:", Object.keys(linhas[0]));

        return [];

    }

    return linhas
    .map(l=>{

        const enderecoBruto =
        String(l[colEnder] ?? "").trim();

        // ENDER = DEPOSITO.RUA.PREDIO.APTO.SALA
        const partes = enderecoBruto.split(".");

        return {

            deposito: icChaveSku(partes[0] ?? ""),

            rua: (partes[1] ?? "").trim(),

            predio: (partes[2] ?? "").trim(),

            apto: (partes[3] ?? "").trim(),

            sala: (partes[4] ?? "").trim(),

            endereco: enderecoBruto,

            sku: normalizarCodigo(colSeq ? l[colSeq] : ""),

            descricao: String(colDesc ? (l[colDesc] ?? "") : "").trim()

        };

    })
    .filter(l=> l.rua !== "");

}

// =====================================
// DUN / EAN
// Cada linha do TXT é UM código de barras de um SKU:
// TIPO_CODIGO = DUN (caixa) ou EAN (unidade), com
// QTDEMBALAGEM (unidades que o código representa).
// Um SKU pode ter vários de cada tipo.
// =====================================

function icNormalizarDunEan(linhas){

    if(!linhas.length) return null;

    const colSeq =
    detectarColuna(linhas[0], ["seqproduto","codigo","código","sku"]);

    const colBarras =
    detectarColuna(linhas[0], ["codigo_barras","codigobarras","codbarras","codigo barras","código de barras"]);

    const colTipo =
    detectarColuna(linhas[0], ["tipo_codigo","tipocodigo","tipo"]);

    const colQtd =
    detectarColuna(linhas[0], ["qtdembalagem","qtd_embalagem","embalagem"]);

    if(!colSeq || !colBarras || !colTipo){

        alert(
            "Não consegui identificar as colunas do arquivo DUN / EAN (SEQPRODUTO, CODIGO_BARRAS, TIPO_CODIGO). Abra o console (F12) e confira as colunas."
        );

        console.log("Colunas DUN/EAN:", Object.keys(linhas[0]));

        return null;

    }

    const mapa = new Map();

    linhas.forEach(l=>{

        const sku = icChaveSku(l[colSeq]);
        const cod = String(l[colBarras] ?? "").trim();
        const tipo = String(l[colTipo] ?? "").trim().toUpperCase();

        if(!sku || !cod) return;

        if(tipo !== "DUN" && tipo !== "EAN") return;

        let reg = mapa.get(sku);

        if(!reg){

            reg = { dun: [], ean: [] };
            mapa.set(sku, reg);

        }

        reg[tipo === "DUN" ? "dun" : "ean"].push({
            cod,
            qtd: colQtd ? (Number(String(l[colQtd] ?? "").replace(",", ".")) || 1) : 1
        });

    });

    // menor embalagem primeiro (EAN de unidade antes do EAN de caixa)
    mapa.forEach(reg=>{

        reg.dun.sort((a,b)=> a.qtd - b.qtd);
        reg.ean.sort((a,b)=> a.qtd - b.qtd);

    });

    console.log("Inventário Cíclico — DUN/EAN:", mapa.size, "SKUs");

    return mapa;

}

// até 2 códigos por célula; o resto vira "+N".
// DUN sempre mostra o ×qtd (unidades por caixa);
// EAN só mostra ×qtd quando não é de 1 unidade.

const IC_MAX_CODIGOS_CELULA = 2;

function icCelulaCodigos(sku, tipo){

    const reg = icMapaDunEan?.get(icChaveSku(sku));

    const lista = reg ? reg[tipo] : [];

    if(!lista || !lista.length){

        return `<td class="centro cb-vazio">—</td>`;

    }

    const mostrados = lista.slice(0, IC_MAX_CODIGOS_CELULA);

    const resto = lista.length - mostrados.length;

    const linhas = mostrados.map(c=>{

        const mostrarQtd = tipo === "dun" || c.qtd > 1;

        return `<div class="cb">${c.cod}${mostrarQtd ? `<span class="cb-qtd"> ×${c.qtd}</span>` : ""}</div>`;

    }).join("");

    return `<td class="centro cb-cel">${linhas}${resto > 0 ? `<div class="cb-mais">+${resto}</div>` : ""}</td>`;

}

// =====================================
// FORMA DE ABASTECIMENTO
// Coluna "Produto : Forma de Abastecimento" traz a
// descrição e a forma juntas, separadas por " : ".
// A forma é o trecho depois do ÚLTIMO " : ".
//   "Interno pelo CD3"            -> Interno CD     (Inversa)
//   "Compra Entrega CD3 [...]"    -> Compra Entrega (Depósito)
//   qualquer outra (ex.: "Compra CD FLV") sai com o
//   nome original, sem regra.
// =====================================

function icClassificarFormaAbast(forma){

    const f = String(forma ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

    if(!f) return null;

    if(f.startsWith("interno")){

        return { tipo:"interno", rotulo:"Interno CD", regra:"Inversa", original:forma };

    }

    if(f.startsWith("compra entrega")){

        return { tipo:"compra", rotulo:"Compra Entrega", regra:"Depósito", original:forma };

    }

    return { tipo:"outro", rotulo:String(forma).trim(), regra:"", original:forma };

}

function icNormalizarFormaAbast(linhas){

    if(!linhas.length) return null;

    const colSeq =
    detectarColuna(linhas[0], ["código produto","codigo produto","cod produto","seqproduto"]);

    const colForma =
    detectarColuna(linhas[0], ["forma de abastecimento","forma abastecimento","abastecimento"]);

    if(!colSeq || !colForma){

        alert(
            "Não consegui identificar as colunas do arquivo Forma de Abastecimento (Código Produto e Produto : Forma de Abastecimento). Abra o console (F12) e confira as colunas."
        );

        console.log("Colunas Forma de Abastecimento:", Object.keys(linhas[0]));

        return null;

    }

    const mapa = new Map();

    linhas.forEach(l=>{

        const sku = icChaveSku(l[colSeq]);

        const texto = String(l[colForma] ?? "");

        const pos = texto.lastIndexOf(" : ");

        if(!sku || pos < 0) return;

        const reg = icClassificarFormaAbast(texto.slice(pos + 3));

        if(reg && !mapa.has(sku)) mapa.set(sku, reg);

    });

    console.log("Inventário Cíclico — Forma de Abastecimento:", mapa.size, "SKUs");

    return mapa;

}

// Célula de descrição: etiqueta da forma de abastecimento
// (com a regra Inversa / Depósito) + descrição do produto
function icCelulaDescricao(sku, descricao){

    const desc = descricao || "—";

    const reg = (sku && icMapaFormaAbast)
    ? icMapaFormaAbast.get(icChaveSku(sku))
    : null;

    if(!reg) return `<td>${desc}</td>`;

    const texto = reg.regra
    ? `${reg.rotulo} · ${reg.regra}`
    : reg.rotulo;

    return `<td><span class="abast abast-${reg.tipo}">${texto}</span> ${desc}</td>`;

}

// =====================================
// LISTA DE RUAS (união dos dois arquivos,
// agrupada por pavilhão via obterPavilhao()
// já existente no script.js)
// =====================================

// Contagens por "DEPÓSITO|RUA", calculadas uma vez ao processar.
// Os KPIs passam a somar só as ruas marcadas (centenas de itens)
// em vez de refiltrar e reordenar dezenas de milhares de linhas
// a cada clique no filtro — era isso que travava a tela.
let icContagemPorRua = new Map();

function icStatusOcupado(status){

    const s = String(status ?? "").toLowerCase();

    return s === "ocupado" || s === "reservado";

}

function icStatusDisponivel(status){

    const s = String(status ?? "").toLowerCase();

    return s === "disponivel" || s === "disponível";

}

function icMontarListaDeRuas(){

    const depositos = new Set();
    const ruas = new Map();

    icContagemPorRua = new Map();

    const contagem = chave=>{

        let c = icContagemPorRua.get(chave);

        if(!c){

            c = {pickings:0, pulmoes:0, ocupados:0, disponiveis:0};

            icContagemPorRua.set(chave, c);

        }

        return c;

    };

    icDadosRuasFixas.forEach(l=>{

        contagem(icChaveRua(l.deposito, l.rua)).pickings++;

    });

    icDadosPulmao.forEach(l=>{

        const c = contagem(icChaveRua(l.deposito, l.rua));

        c.pulmoes++;

        if(icStatusOcupado(l.status)) c.ocupados++;
        else if(icStatusDisponivel(l.status)) c.disponiveis++;

    });

    [...icDadosPulmao, ...icDadosRuasFixas].forEach(l=>{

        depositos.add(l.deposito);

        const chave = icChaveRua(l.deposito, l.rua);

        if(!ruas.has(chave)){

            ruas.set(chave, {
                chave,
                deposito: l.deposito,
                codigo: l.rua,
                pavilhao: obterPavilhao(l.rua)
            });

        }

    });

    const ordem = (a,b)=>
    IC_COLLATOR.compare(String(a), String(b));

    // "Sem depósito" (código vazio) vai pro fim
    icDepositosDisponiveis =
    Array.from(depositos)
    .sort((a,b)=>
        (a === "") - (b === "") || ordem(a,b)
    );

    icRuasDisponiveis =
    Array.from(ruas.values())
    .sort((a,b)=>
        (a.deposito === "") - (b.deposito === "") ||
        ordem(a.deposito, b.deposito) ||
        ordem(a.codigo, b.codigo)
    );

}

// =====================================
// FILTRO DE DEPÓSITO (mesmo componente
// do filtro de rua). Ao mudar, a lista de
// ruas é refeita só com as ruas que as
// consultas 34/25 trazem para os depósitos
// marcados.
// =====================================

function icPopularFiltroDeposito(){

    const opcoes =
    document.getElementById("icFiltroDepositoOpcoes");

    if(!opcoes) return;

    if(!icDepositosDisponiveis.length){

        opcoes.innerHTML =
        `<p class="ic-aviso-vazio">Nenhum depósito encontrado nos arquivos carregados.</p>`;

        icAtualizarLabelDeposito();

        return;

    }

    const itensAntes =
    Array.from(document.querySelectorAll(".icFiltroDepositoItem"));

    const marcadosAntes =
    new Set(itensAntes.filter(c=> c.checked).map(c=> c.value));

    const estavamTodos =
    !itensAntes.length || marcadosAntes.size === itensAntes.length;

    let html = `
    <label class="filtro-pavilhao-item filtro-pavilhao-todos">
        <input
            type="checkbox"
            id="icFiltroDepositoTodos"
            onchange="icAlternarTodosDepositos(this)">
        Todos os Depósitos
    </label>
    <div class="filtro-pavilhao-separador"></div>
    `;

    icDepositosDisponiveis.forEach(codigo=>{

        const marcado =
        estavamTodos || marcadosAntes.has(codigo);

        html += `
        <label class="filtro-pavilhao-item">
            <input
                type="checkbox"
                class="icFiltroDepositoItem"
                value="${codigo}"
                ${marcado ? "checked" : ""}
                onchange="icAtualizarSelecaoDepositos()">
            ${icNomeDeposito(codigo)}
        </label>
        `;

    });

    opcoes.innerHTML = html;

    icSincronizarTodosDeposito();
    icAtualizarLabelDeposito();

}

function icToggleDepositoDropdown(){

    const opcoes =
    document.getElementById("icFiltroDepositoOpcoes");

    if(!opcoes) return;

    opcoes.style.display =
    opcoes.style.display === "none"
    ? "block"
    : "none";

}

document.addEventListener("click", function(e){

    const container =
    document.getElementById("icFiltroDepositoMulti");

    const opcoes =
    document.getElementById("icFiltroDepositoOpcoes");

    if(container && opcoes && !container.contains(e.target)){

        opcoes.style.display = "none";

    }

});

function icAlternarTodosDepositos(chkTodos){

    document
    .querySelectorAll(".icFiltroDepositoItem")
    .forEach(chk=>{

        chk.checked = chkTodos.checked;

    });

    icAoMudarDeposito();

}

function icAtualizarSelecaoDepositos(){

    icSincronizarTodosDeposito();
    icAoMudarDeposito();

}

function icSincronizarTodosDeposito(){

    const chkTodos =
    document.getElementById("icFiltroDepositoTodos");

    if(!chkTodos) return;

    chkTodos.checked =
    Array.from(document.querySelectorAll(".icFiltroDepositoItem"))
    .every(chk => chk.checked);

}

// O rótulo atualiza na hora; a lista de ruas e os KPIs são
// refeitos logo depois, num único passo, mesmo que vários
// depósitos sejam marcados em sequência (o clique não trava).
let icTimerDeposito = null;

function icAoMudarDeposito(){

    icAtualizarLabelDeposito();

    clearTimeout(icTimerDeposito);

    icTimerDeposito = setTimeout(()=>{

        icPopularFiltroRua();
        icAtualizarResumo();

    }, 80);

}

function icAtualizarLabelDeposito(){

    const label =
    document.getElementById("icFiltroDepositoLabel");

    if(!label) return;

    const itens =
    Array.from(document.querySelectorAll(".icFiltroDepositoItem"));

    if(!itens.length){

        label.innerText = "Processe os arquivos primeiro";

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

        label.innerText = icNomeDeposito(marcados[0].value);

    }
    else{

        label.innerText =
        "Depósitos " + marcados.map(chk => chk.value || "—").join(", ");

    }

}

// Sempre devolve a lista dos depósitos marcados
// (vazia = nenhum marcado = nada passa).
function icObterDepositosFiltroAtual(){

    const itens =
    Array.from(document.querySelectorAll(".icFiltroDepositoItem"));

    if(!itens.length){

        return icDepositosDisponiveis.slice();

    }

    return itens
    .filter(chk => chk.checked)
    .map(chk => chk.value);

}

function icRuasDoFiltroDeposito(){

    const depositos =
    new Set(icObterDepositosFiltroAtual());

    return icRuasDisponiveis
    .filter(r=> depositos.has(r.deposito));

}

function icResumoDepositosSelecionados(){

    const itens =
    Array.from(document.querySelectorAll(".icFiltroDepositoItem"));

    if(!itens.length) return "—";

    const marcados =
    itens.filter(chk => chk.checked);

    if(!marcados.length) return "Nenhum depósito selecionado";

    if(marcados.length === itens.length) return "Todos os depósitos";

    return marcados
    .map(chk => icNomeDeposito(chk.value))
    .join(", ");

}

// =====================================
// FILTRO DE RUA (mesmo padrão visual do
// filtro de rua do Comparativo — dropdown
// com checkboxes agrupados por pavilhão)
// =====================================

function icPopularFiltroRua(){

    const opcoes =
    document.getElementById("icFiltroRuaOpcoes");

    if(!opcoes) return;

    const ruasVisiveis =
    icRuasDoFiltroDeposito();

    if(!ruasVisiveis.length){

        opcoes.innerHTML =
        icRuasDisponiveis.length
        ? `<p class="ic-aviso-vazio">Selecione ao menos um depósito para listar as ruas.</p>`
        : `<p class="ic-aviso-vazio">Nenhuma rua encontrada nos arquivos carregados.</p>`;

        icAtualizarLabelRua();

        return;

    }

    // Mantém a seleção de rua ao trocar de depósito: se
    // estavam todas marcadas, as ruas novas também entram
    // marcadas; se havia uma seleção, ela é mantida.
    const itensAntes =
    Array.from(document.querySelectorAll(".icFiltroRuaItem"));

    const marcadasAntes =
    new Set(itensAntes.filter(c=> c.checked).map(c=> c.value));

    const estavamTodas =
    !itensAntes.length || marcadasAntes.size === itensAntes.length;

    const algumaMantida =
    ruasVisiveis.some(r=> marcadasAntes.has(r.chave));

    const marcarTodas =
    estavamTodas || !algumaMantida;

    const variosDepositos =
    new Set(ruasVisiveis.map(r=> r.deposito)).size > 1;

    let html = `
    <label class="filtro-pavilhao-item filtro-pavilhao-todos">
        <input
            type="checkbox"
            id="icFiltroRuaTodos"
            onchange="icAlternarTodasRuas(this)">
        Todas as Ruas
    </label>
    <div class="filtro-pavilhao-separador"></div>
    `;

    let grupoAtual = null;

    ruasVisiveis.forEach(({chave, deposito, codigo, pavilhao})=>{

        // Depósito 4 (perecível) tem ruas próprias: o título
        // do grupo é o depósito; o pavilhão só entra quando
        // é um dos depósitos tradicionais.
        const grupo =
        variosDepositos
        ? `${icNomeDeposito(deposito)}${IC_NOMES_DEPOSITO[deposito] ? "" : " · " + pavilhao}`
        : (IC_NOMES_DEPOSITO[deposito] ? icNomeDeposito(deposito) : pavilhao);

        if(grupo !== grupoAtual){

            grupoAtual = grupo;

            html += `<div class="filtro-rua-grupo-titulo-ic">${grupo}</div>`;

        }

        const marcado =
        marcarTodas || marcadasAntes.has(chave);

        html += `
        <label class="filtro-pavilhao-item">
            <input
                type="checkbox"
                class="icFiltroRuaItem"
                value="${chave}"
                data-rua="${codigo}"
                ${marcado ? "checked" : ""}
                onchange="icAtualizarSelecaoRuas()">
            Rua ${codigo}
        </label>
        `;

    });

    opcoes.innerHTML = html;

    const chkTodos =
    document.getElementById("icFiltroRuaTodos");

    if(chkTodos){

        chkTodos.checked =
        Array.from(document.querySelectorAll(".icFiltroRuaItem"))
        .every(chk => chk.checked);

    }

    icAtualizarLabelRua();

}

function icToggleRuaDropdown(){

    const opcoes =
    document.getElementById("icFiltroRuaOpcoes");

    if(!opcoes) return;

    opcoes.style.display =
    opcoes.style.display === "none"
    ? "block"
    : "none";

}

document.addEventListener("click", function(e){

    const container =
    document.getElementById("icFiltroRuaMulti");

    const opcoes =
    document.getElementById("icFiltroRuaOpcoes");

    if(container && opcoes && !container.contains(e.target)){

        opcoes.style.display = "none";

    }

});

function icAlternarTodasRuas(chkTodos){

    document
    .querySelectorAll(".icFiltroRuaItem")
    .forEach(chk=>{

        chk.checked = chkTodos.checked;

    });

    icAtualizarLabelRua();
    icAtualizarResumo();

}

function icAtualizarSelecaoRuas(){

    const itens =
    document.querySelectorAll(".icFiltroRuaItem");

    const chkTodos =
    document.getElementById("icFiltroRuaTodos");

    const todosMarcados =
    Array.from(itens)
    .every(chk => chk.checked);

    if(chkTodos){

        chkTodos.checked = todosMarcados;

    }

    icAtualizarLabelRua();
    icAtualizarResumo();

}

function icAtualizarLabelRua(){

    const label =
    document.getElementById("icFiltroRuaLabel");

    if(!label) return;

    const itens =
    Array.from(
        document.querySelectorAll(".icFiltroRuaItem")
    );

    if(!itens.length){

        label.innerText = "Processe os arquivos primeiro";

        return;

    }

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

// array vazio = todas marcadas = sem filtro
// (mesma convenção do resto do app)
function icObterRuasFiltroAtual(){

    const itens =
    Array.from(
        document.querySelectorAll(".icFiltroRuaItem")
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
// DADOS FILTRADOS (picking / pulmão)
// ordenados por endereço (rua.predio.apto.sala)
// =====================================

// Ordem: rua → lado (ÍMPARES primeiro, depois PARES)
// → prédio → apto → sala. O lado é definido pelo número
// do prédio (ex.: 115 = ímpar, 116 = par). Vale para
// Picking e Pulmão (os dois usam este comparador).
const IC_COLLATOR = new Intl.Collator("pt-BR", {numeric:true});

function icNumeroOuNaN(valor){

    const n = parseInt(String(valor).trim(), 10);

    return n;

}

function icCompararDeposito(a, b){

    return IC_COLLATOR.compare(
        String(a.deposito ?? ""),
        String(b.deposito ?? "")
    );

}

function icCompararEndereco(a, b){

    // 0) Depósito
    const cmpDep = icCompararDeposito(a, b);

    if(cmpDep !== 0) return cmpDep;

    // 1) Rua
    const cmpRua = IC_COLLATOR.compare(String(a.rua), String(b.rua));

    if(cmpRua !== 0) return cmpRua;

    // 2) Lado: ímpar (0) antes de par (1)
    const predioA = icNumeroOuNaN(a.predio);
    const predioB = icNumeroOuNaN(b.predio);

    const ladoA = (!isNaN(predioA) && predioA % 2 === 0) ? 1 : 0;
    const ladoB = (!isNaN(predioB) && predioB % 2 === 0) ? 1 : 0;

    if(ladoA !== ladoB) return ladoA - ladoB;

    // 3) Prédio → apto → sala (ordem natural crescente)
    return (
        IC_COLLATOR.compare(String(a.predio), String(b.predio)) ||
        IC_COLLATOR.compare(String(a.apto), String(b.apto)) ||
        IC_COLLATOR.compare(String(a.sala), String(b.sala))
    );

}

// Ordem do PULMÃO: rua → LADO (todo o lado ÍMPAR primeiro, depois
// todo o lado PAR) → ALTURA (crescente) → prédio → apto → sala.
// Altura = dezena do apto (21/22 = 2, 31/32 = 3, 41/42 = 4...).
// Em cada lado, termina a altura 21/22 em todos os prédios antes de
// subir para a 31/32, e assim por diante.
function icCompararEnderecoPulmao(a, b){

    // 0) Depósito
    const cmpDep = icCompararDeposito(a, b);

    if(cmpDep !== 0) return cmpDep;

    // 1) Rua
    const cmpRua = IC_COLLATOR.compare(String(a.rua), String(b.rua));

    if(cmpRua !== 0) return cmpRua;

    // 2) Lado: ímpar (0) antes de par (1)
    const predioA = icNumeroOuNaN(a.predio);
    const predioB = icNumeroOuNaN(b.predio);

    const ladoA = (!isNaN(predioA) && predioA % 2 === 0) ? 1 : 0;
    const ladoB = (!isNaN(predioB) && predioB % 2 === 0) ? 1 : 0;

    if(ladoA !== ladoB) return ladoA - ladoB;

    // 3) Altura = dezena do apto, em ordem crescente
    //    (apto sem número vai para o fim)
    const aptoA = icNumeroOuNaN(a.apto);
    const aptoB = icNumeroOuNaN(b.apto);

    const alturaA = isNaN(aptoA) ? Infinity : Math.floor(aptoA / 10);
    const alturaB = isNaN(aptoB) ? Infinity : Math.floor(aptoB / 10);

    if(alturaA !== alturaB) return alturaA < alturaB ? -1 : 1;

    // 4) Prédio → apto → sala (ordem natural crescente)
    return (
        IC_COLLATOR.compare(String(a.predio), String(b.predio)) ||
        IC_COLLATOR.compare(String(a.apto), String(b.apto)) ||
        IC_COLLATOR.compare(String(a.sala), String(b.sala))
    );

}

// Depósito + rua. A rua é comparada pela chave
// "DEPÓSITO|RUA", então a mesma numeração de rua em
// depósitos diferentes não se mistura.
function icPassaFiltros(){

    const depositos =
    new Set(icObterDepositosFiltroAtual());

    // todas as ruas marcadas (ou lista ainda vazia) = sem filtro
    // de rua; nenhuma marcada = nada passa
    const itensRua =
    Array.from(document.querySelectorAll(".icFiltroRuaItem"));

    const semFiltroRua =
    !itensRua.length || itensRua.every(chk => chk.checked);

    const ruas =
    new Set(itensRua.filter(chk => chk.checked).map(chk => chk.value));

    return l=>
        depositos.has(l.deposito) &&
        (semFiltroRua || ruas.has(icChaveRua(l.deposito, l.rua))) &&
        icSkuPassaExcel(l);

}

function icFiltrarPickings(){

    return icDadosRuasFixas
    .filter(icPassaFiltros())
    .slice()
    .sort(icCompararEndereco);

}

function icFiltrarPulmoes(){

    return icDadosPulmao
    .filter(icPassaFiltros())
    .slice()
    .sort(icCompararEnderecoPulmao);

}

// =====================================
// RESUMO / KPIs (atualiza sempre que a
// seleção de rua muda)
// =====================================

function icAtualizarResumo(){

    const depositos =
    new Set(icObterDepositosFiltroAtual());

    const itensRua =
    Array.from(document.querySelectorAll(".icFiltroRuaItem"));

    const semFiltroRua =
    !itensRua.length || itensRua.every(chk => chk.checked);

    const ruas =
    new Set(itensRua.filter(chk => chk.checked).map(chk => chk.value));

    let pickings = 0, pulmoes = 0, ocupados = 0, disponiveis = 0;

    // Sem Excel, mantém a agregação original por rua (rápida).
    // Com Excel, usa a mesma interseção que as duas impressões, sem ordenar.
    if(icFiltroSkuExcel !== null){
        const passa = icPassaFiltros();
        for(const item of icDadosRuasFixas){
            if(passa(item)) pickings++;
        }
        for(const item of icDadosPulmao){
            if(!passa(item)) continue;
            pulmoes++;
            if(icStatusOcupado(item.status)) ocupados++;
            else if(icStatusDisponivel(item.status)) disponiveis++;
        }
    }
    else icContagemPorRua.forEach((c, chave)=>{

        const deposito = chave.slice(0, chave.indexOf("|"));

        if(!depositos.has(deposito)) return;

        if(!semFiltroRua && !ruas.has(chave)) return;

        pickings += c.pickings;
        pulmoes += c.pulmoes;
        ocupados += c.ocupados;
        disponiveis += c.disponiveis;

    });

    setTexto("icKpiPickings", pickings);
    setTexto("icKpiPulmoesTotal", pulmoes);
    setTexto("icKpiPulmoesOcupados", ocupados);
    setTexto("icKpiPulmoesDisponiveis", disponiveis);

    if(icExcelEstado !== "lendo" && icExcelEstado !== "erro") icMostrarEstadoExcel();

}

// =====================================
// IMPRESSÃO — CABEÇALHO COMUM
// =====================================

function icResumoRuasSelecionadas(){

    const itens =
    Array.from(
        document.querySelectorAll(".icFiltroRuaItem")
    );

    if(!itens.length) return "—";

    const marcados =
    itens.filter(chk => chk.checked);

    if(!marcados.length) return "Nenhuma rua selecionada";

    if(marcados.length === itens.length) return "Todas as ruas";

    return marcados.map(chk => chk.dataset.rua).join(", ");

}

function icAbrirJanelaImpressao(){

    const janela = window.open("", "_blank");

    if(!janela){

        alert("Permita pop-ups para este site.");

        return null;

    }

    return janela;

}

// =====================================
// IMPRESSÃO — PICKING (APANHA)
// =====================================

function icImprimirPickings(){

    if(!icExcelPermiteImprimir()) return;

    if(!icDadosRuasFixas.length){

        alert(
            "Processe os arquivos do Inventário Cíclico antes de imprimir."
        );

        return;

    }

    const dados = icFiltrarPickings();

    if(!dados.length){

        alert(
            "Nenhum endereço de picking encontrado para os filtros selecionados."
        );

        return;

    }

    const janela = icAbrirJanelaImpressao();

    if(!janela) return;

    let linhasHtml = "";
    let ruaAtualImpressao = null;
    let alertasValidade = 0;

    const hoje = icHojeMeiaNoite();

    dados.forEach(item=>{

        const grupoImpressao = icChaveRua(item.deposito, item.rua);

        if(grupoImpressao !== ruaAtualImpressao){

            ruaAtualImpressao = grupoImpressao;

            linhasHtml += `
            <tr class="grupo-rua">
                <td colspan="${icMapaDunEan ? 6 : 4}">${icNomeDeposito(item.deposito)} · Rua ${item.rua}</td>
            </tr>
            `;

        }

        const validade = icValidadeDoItem(item, hoje);

        if(validade?.alerta) alertasValidade++;

        linhasHtml += `
        <tr${validade?.alerta ? ` class="linha-alerta"` : ""}>
            <td class="tag">${item.rua}.${item.predio}.${item.apto}.${item.sala}${htmlSeqEndereco(icSeqEndereco(item))}${htmlValidade(validade)}</td>
            <td class="centro">${item.sku || "—"}</td>
            ${icMapaDunEan ? icCelulaCodigos(item.sku, "dun") + icCelulaCodigos(item.sku, "ean") : ""}
            ${icCelulaDescricao(item.sku, item.descricao)}
            <td class="qtd"><input type="text" class="input-contagem"></td>
        </tr>
        `;

    });

    const html = icMontarHtmlImpressao({

        titulo: "📋 INVENTÁRIO CÍCLICO — PICKING (APANHA)",

        subtitulo: "Comercial Zaffari · CD-107 · Nova Santa Rita/RS",

        total: dados.length,

        alertasValidade,

        cabecalhoColunas: `
        <th>Endereço</th>
        <th class="centro">SKU</th>
        ${icMapaDunEan ? `<th class="centro">DUN</th><th class="centro">EAN</th>` : ""}
        <th>Descrição</th>
        <th class="centro">Qtd. Contada</th>
        `,

        linhasHtml

    });

    janela.document.open();
    janela.document.write(html);
    janela.document.close();
    janela.focus();

}

// =====================================
// IMPRESSÃO — PULMÃO
// =====================================

function icImprimirPulmoes(){

    if(!icExcelPermiteImprimir()) return;

    if(!icDadosPulmao.length){

        alert(
            "Processe os arquivos do Inventário Cíclico antes de imprimir."
        );

        return;

    }

    const dados = icFiltrarPulmoes();

    if(!dados.length){

        alert(
            "Nenhum endereço de pulmão encontrado para os filtros selecionados."
        );

        return;

    }

    const janela = icAbrirJanelaImpressao();

    if(!janela) return;

    let linhasHtml = "";
    let ruaAtualImpressao = null;
    let alertasValidade = 0;

    const hoje = icHojeMeiaNoite();

    dados.forEach(item=>{

        const grupoImpressao = icChaveRua(item.deposito, item.rua);

        if(grupoImpressao !== ruaAtualImpressao){

            ruaAtualImpressao = grupoImpressao;

            linhasHtml += `
            <tr class="grupo-rua">
                <td colspan="${icMapaDunEan ? 7 : 5}">${icNomeDeposito(item.deposito)} · Rua ${item.rua}</td>
            </tr>
            `;

        }

        const statusClasse =
        `status-${item.status.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"")}`;

        const validade = icValidadeDoItem(item, hoje);

        if(validade?.alerta) alertasValidade++;

        linhasHtml += `
        <tr${validade?.alerta ? ` class="linha-alerta"` : ""}>
            <td class="tag">${item.rua}.${item.predio}.${item.apto}.${item.sala}${htmlSeqEndereco(icSeqEndereco(item))}${htmlValidade(validade)}</td>
            <td class="centro"><span class="status-pill ${statusClasse}">${item.status || "—"}</span></td>
            <td class="centro">${item.sku || "—"}</td>
            ${icMapaDunEan ? icCelulaCodigos(item.sku, "dun") + icCelulaCodigos(item.sku, "ean") : ""}
            ${icCelulaDescricao(item.sku, item.descricao)}
            <td class="qtd"><input type="text" class="input-contagem"></td>
        </tr>
        `;

    });

    const html = icMontarHtmlImpressao({

        titulo: "📦 INVENTÁRIO CÍCLICO — PULMÃO",

        subtitulo: "Comercial Zaffari · CD-107 · Nova Santa Rita/RS",

        total: dados.length,

        alertasValidade,

        cabecalhoColunas: `
        <th>Endereço</th>
        <th class="centro">Status</th>
        <th class="centro">SKU</th>
        ${icMapaDunEan ? `<th class="centro">DUN</th><th class="centro">EAN</th>` : ""}
        <th>Descrição</th>
        <th class="centro">Qtd. Contada</th>
        `,

        linhasHtml

    });

    janela.document.open();
    janela.document.write(html);
    janela.document.close();
    janela.focus();

}

// =====================================
// MONTAGEM DO HTML DE IMPRESSÃO
// (folha de contagem em branco — sem
// valor do sistema pra comparar, já que
// nenhum dos dois arquivos traz
// quantidade; só endereço + produto
// esperado + espaço pro conferente
// escrever a contagem física)
// =====================================

function icMontarHtmlImpressao({titulo, subtitulo, total, alertasValidade = 0, cabecalhoColunas, linhasHtml}){

    return `
<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<title>${titulo}</title>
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
    font-size:17px;
}

h2.subtitulo{
    margin:0 0 14px 0;
    text-align:center;
    color:#6b7280;
    font-size:11px;
    font-weight:normal;
    text-transform:uppercase;
    letter-spacing:.04em;
}

.info{
    display:flex;
    justify-content:space-between;
    flex-wrap:wrap;
    gap:8px;
    margin-bottom:6px;
    padding-bottom:10px;
    border-bottom:1px solid #d9d9d9;
    font-size:12px;
}

.info b{
    color:#1e3a8a;
}

.assinatura{
    display:flex;
    justify-content:space-between;
    gap:28px;
    margin:16px 0 14px;
    font-size:12px;
}

.assinatura div.lote{
    flex:.7;
}

.assinatura div{
    flex:1;
    border-top:1px solid #999;
    padding-top:4px;
    text-align:center;
    color:#6b7280;
}

table.itens{
    width:100%;
    border-collapse:collapse;
    font-size:11.5px;
}

table.itens th{
    text-align:left;
    font-size:9px;
    text-transform:uppercase;
    letter-spacing:.03em;
    color:#6b7280;
    padding:6px;
    border-bottom:2px solid #1e3a8a;
    position:sticky;
    top:0;
    background:#fff;
}

table.itens td{
    padding:6px;
    border-bottom:1px solid #eee;
    vertical-align:middle;
}

table.itens td.tag{
    font-weight:bold;
    color:#1e3a8a;
    white-space:nowrap;
}

table.itens td.tag .seq-end{
    font-weight:normal;
    font-size:9px;
    color:#6b7280;
    margin-left:4px;
}

table.itens td.centro{
    text-align:center;
}

table.itens td.tag .val{
    font-weight:normal;
    font-size:9px;
    color:#6b7280;
    margin-top:2px;
}

table.itens td.tag .val-alerta{
    display:inline-block;
    font-weight:bold;
    color:#b4232f;
    background:#fbe6e8;
    border:1px solid #D9333F;
    border-radius:8px;
    padding:1px 6px;
}

table.itens tr.linha-alerta td{
    background:#fff6f6;
}

table.itens tr.linha-alerta td:first-child{
    box-shadow:inset 3px 0 0 #D9333F;
}

.aviso-validade{
    margin-top:8px;
    padding:6px 10px;
    border:1px solid #D9333F;
    border-left-width:4px;
    border-radius:4px;
    background:#fbe6e8;
    color:#b4232f;
    font-size:11.5px;
}

table.itens tr.grupo-rua td{
    background:#eef1f8;
    font-weight:bold;
    color:#0E1B3D;
    font-size:11px;
    padding:6px 8px;
    border-bottom:1px solid #c7cfe6;
    border-top:1px solid #c7cfe6;
}

table.itens tr.grupo-rua:first-child td{
    border-top:none;
}

td.cb-cel,
td.cb-vazio{
    padding-left:3px;
    padding-right:3px;
    white-space:nowrap;
}

td.cb-vazio{
    color:#9ca3af;
}

.cb{
    font-family:Consolas,"Courier New",monospace;
    font-size:9.5px;
    line-height:1.35;
    letter-spacing:-.01em;
}

.cb-qtd{
    font-family:Arial,Helvetica,sans-serif;
    font-size:8px;
    color:#6b7280;
}

.cb-mais{
    font-size:8px;
    color:#6b7280;
}

table.itens th.centro{
    text-align:center;
}

td.qtd{
    width:100px;
}

.input-contagem{
    width:100%;
    min-width:80px;
    border:none;
    border-bottom:1.4px solid #999;
    text-align:center;
    font-size:12px;
    font-family:inherit;
    padding:3px 4px;
    background:transparent;
}

.status-pill{
    display:inline-block;
    font-size:9.5px;
    font-weight:bold;
    padding:2px 7px;
    border-radius:9px;
    background:#f3f4f6;
    color:#444;
    white-space:nowrap;
}

.status-pill.status-ocupado{ background:#e4ecf9; color:#2E63A8; }
.status-pill.status-reservado{ background:#fcefdd; color:#b06e00; }
.status-pill.status-disponivel{ background:#e3f7ec; color:#1E9E5C; }
.status-pill.status-bloqueado{ background:#fbe6e8; color:#D9333F; }
.status-pill.status-inativo{ background:#f0f0f0; color:#888; }

.abast{
    display:inline-block;
    font-size:8.5px;
    font-weight:bold;
    padding:1px 6px;
    margin-right:4px;
    border-radius:8px;
    border:1px solid;
    white-space:nowrap;
    vertical-align:1px;
}

.abast-interno{ background:#fcefdd; color:#b06e00; border-color:#e48b00; }
.abast-compra{ background:#e4ecf9; color:#2E63A8; border-color:#2E63A8; }
.abast-outro{ background:#f3f4f6; color:#555; border-color:#bbb; }

.legenda-abast{
    display:flex;
    align-items:center;
    flex-wrap:wrap;
    gap:6px;
    margin-top:8px;
    font-size:11px;
}

.legenda-abast b{
    color:#1e3a8a;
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

@media print{

    .toolbar{
        display:none;
    }

    table.itens tr.grupo-rua td{
        -webkit-print-color-adjust:exact;
        print-color-adjust:exact;
    }

    .status-pill,
    .abast,
    .val-alerta,
    .aviso-validade,
    tr.linha-alerta td{
        -webkit-print-color-adjust:exact;
        print-color-adjust:exact;
    }

    table.itens{
        page-break-inside:auto;
    }

    table.itens tr{
        page-break-inside:avoid;
    }

}

</style>
</head>
<body>

<div class="toolbar">
    <button class="btn-imprimir" onclick="window.print()">🖨️ Imprimir</button>
</div>

<h1>${titulo}</h1>
<h2 class="subtitulo">${subtitulo}</h2>

<div class="info">
    <div><b>Data:</b> ${new Date().toLocaleString("pt-BR")}</div>
    <div><b>Depósito(s):</b> ${icResumoDepositosSelecionados()}</div>
    <div><b>Rua(s):</b> ${icResumoRuasSelecionadas()}</div>
    <div><b>Total de endereços:</b> ${total}</div>
    ${icFiltroSkuExcel !== null ? `<div><b>Filtro Excel:</b> ${icFiltroSkuExcel.size.toLocaleString("pt-BR")} SKUs importados</div>` : ""}
</div>

${icMapaFormaAbast ? `
<div class="legenda-abast">
    <b>Forma de abastecimento:</b>
    <span class="abast abast-interno">Interno CD · Inversa</span>
    <span class="abast abast-compra">Compra Entrega · Depósito</span>
</div>
` : ""}

${alertasValidade ? `
<div class="aviso-validade">
    <b>⚠ ${alertasValidade} ${alertasValidade === 1 ? "endereço" : "endereços"} com validade em até ${IC_DIAS_ALERTA_VALIDADE} dias</b>
    (ou já vencido) a partir de ${new Date().toLocaleDateString("pt-BR")} — marcados em vermelho na lista.
</div>
` : ""}

<div class="assinatura">
    <div class="lote">Lote</div>
    <div>Conferente</div>
    <div>Visto Liderança</div>
</div>

<table class="itens">
<thead>
<tr>
${cabecalhoColunas}
</tr>
</thead>
<tbody>
${linhasHtml}
</tbody>
</table>

</body>
</html>
`;

}
