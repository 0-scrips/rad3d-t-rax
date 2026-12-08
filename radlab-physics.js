/* =====================================================================
   RADLAB // SIM-X — Motor Físico e Radiográfico 2D (Tórax PA & Perfil)
   Compatível 100% offline via file:/// (script clássico em window.RadLabPhysics)
   ===================================================================== */
(function (global) {
  'use strict';

  const SCENE_CM_PER_UNIT = 20;             // 1 unidade 3D = 20 cm reais (5,0 unid. = 100 cm; 9,0 unid. = 180 cm)
  const TUBE_SCALE = 0.21;                  // escala compacta e proporcional ao paciente de 1,72 m (Bushong Fig. 7.3 / 7.10B)
  const ANODE_X = 1.6;                      // face frontal do ânodo (coord. local da ampola)
  const ANODE_R = 1.1, ANODE_BEVEL = 0.29;  // raio do disco e "queda" do bisel (~14,8° de ângulo anódico)
  const TRACK_R = 0.85;                     // raio médio da pista focal (coord. local)
  const FS_LOCAL_X = ANODE_X + ANODE_BEVEL * TRACK_R / ANODE_R;
  const DET_Y = 0.0;                        // detector digital na Mesa Bucky Horizontal (referência y = 0)
  const SID_TABLE_UNITS = 5.0;              // DFoFi / SID padrão = 100 cm (5,0 unidades acima do detector)
  const SID_WALL_UNITS = 9.0;               // Estativa Vertical (Bucky Mural) a 180 cm (9,0 unidades à direita do tubo)
  const WALL_GRID_X = SID_WALL_UNITS - 0.14;
  const WALL_DET_X = SID_WALL_UNITS - 0.035;
  const TUBE_Y = (DET_Y + SID_TABLE_UNITS) + TRACK_R * TUBE_SCALE; // eixo central do cabeçote/ampola
  const PATIENT = { cy: 0.92, hx: 4.30, hy: 0.48, hz: 1.05 };  // Adulto de 1,72 m = 8,60 unid. (hx = 4,30 unid. de -4,30 a +4,30)
  const BONE = { rShaft: 0.16, rMarrow: 0.075, halfLen: 0.88, rEpi: 0.23 };
  const GRID_Y = 0.18;                      // grade antidifusora na bandeja Bucky logo acima do detector (y = 0)
  const DET_HALF = 1.1;                     // receptor DR 43×43 cm (~2,2 × 2,2 unid.)
  const TABLE_LEN_UNITS = 10.6;             // tampo da Mesa Bucky em escala real: 212 cm = 10,6 unidades
  const FLOOR_Y = -3.8;                     // piso da sala (~76 cm abaixo do detector da mesa)
  const FOOT_PLAT_Y = FLOOR_Y + 0.24;       // topo da plataforma de apoio dos pés na base do Bucky Mural
  const PAT_STAND_CY = FOOT_PLAT_Y + PATIENT.hx; // centro Y do paciente (1,72 m) em pé sobre a plataforma
  const CEIL_Y = 8.2;                       // teto da sala com trilhos da estativa (~2,40 m de pé-direito)
  const UNIT_CM = 9.6 / (PATIENT.hy * 2);   // calibração radiológica de atenuação no paciente (~9,6 cm equivalentes)
  const HEAT_CAP = 150000;                  // capacidade térmica do ânodo (HU)
  const GRID_ACCEPT = Math.atan(1 / 10);    // grade focalizada 10:1
  const PHOTON_SPEED = 5.8;                 // velocidade visual (unid./s)
  const IMG = 260;                          // resolução do detector simulado (260×260 px para alta definição cortical e trabecular)
  const CUT_START = Math.PI * 0.32, CUT_LEN = Math.PI * 1.36;  // corte transversal (+z aberto)

  // Estações clínicas de corrente do tubo (mA): até 200 mA no Foco Fino (0,6 mm); 300–600 mA exigem Foco Grosso (1,2 mm)
  const MA_STATIONS = [50, 100, 150, 200, 300, 400, 500, 600];

  // Definições anatômicas e Presets Clínicos Reais exclusivos das Incidências de Rotina do Tórax (Bontrager Cap. 2)
  const REGION_DEFS = {
    thorax_pa:  { short: 'Tórax PA',     name: 'Tórax PA (Posteroanterior)',  label: 'Tórax PA (Rotina — RC em T7)',     localX: 2.15, cm: 43, receptor: 'wall', tubeAngle: 90, sid: 180, defaultSid: 180, kvp: 115, ma: 300, mas:  4, focus: 'coarse', colX: 35, colZ: 43, zFocus: 0.0 },
    thorax_lat: { short: 'Tórax Perfil', name: 'Tórax Perfil (Lateral Esq.)', label: 'Tórax Perfil Esquerdo (RC em T7)', localX: 2.15, cm: 43, receptor: 'wall', tubeAngle: 90, sid: 180, defaultSid: 180, kvp: 125, ma: 300, mas:  8, focus: 'coarse', colX: 28, colZ: 43, zFocus: 0.0 },
  };
  const FILTER_LOCAL_DIST = 0.25;           // distância do Ponto Focal até o Filtro de Alumínio rente ao cabeçote compacto
  const EI_TARGET = 400;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
  const fmt = (n) => Math.round(n).toLocaleString('pt-BR');
  const degToRad = (d) => (d * Math.PI) / 180;
  const heel = (x) => 1 - 0.22 * (x / DET_HALF + 1) / 2;
  function gauss() {
    let u = 0;
    while (u === 0) u = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
  }

  const EDU_TOPICS = {
    thermionic: {
      title: 'Emissão Termiônica (Efeito Edison)',
      body: `
        <p>Ocorre no <b>cátodo</b> da ampola quando o botão de <b>1º Estágio (Prep)</b> aplica uma corrente elétrica (3 a 5 A) através do filamento espiralado de <b>tungstênio (W)</b>.</p>
        <p>O aquecimento intenso (acima de <b>2.200 °C</b>) fornece energia térmica suficiente para que os elétrons livres vençam a barreira de potencial da superfície metálica, formando uma nuvem eletrônica ao redor do filamento chamada <b>carga espacial</b>, contida e direcionada pela <b>capa focalizadora de níquel</b> (carregada negativamente).</p>
        <div class="formula">Resumo prático: Filamento aquecido no Prep = nuvem de elétrons pronta no cátodo para o disparo.</div>
        <div class="clinical"><b>Na prática (mAs):</b> Quanto maior a corrente de filamento e o tempo (<b>mAs</b>), maior a quantidade de elétrons na nuvem de carga espacial e, consequentemente, maior a quantidade de fótons de raios X emitidos.</div>
      `
    },
    brems: {
      title: 'Radiação de Freamento (Bremsstrahlung)',
      body: `
        <p>É a principal forma de produção de raios X na ampola (~80% a 100% do feixe útil). Quando os elétrons acelerados pela alta tensão (<b>kVp</b>) passam próximos ao núcleo pesado de <b>tungstênio (Z = 74)</b> no ânodo, o forte campo elétrico positivo desacelera e desvia bruscamente o elétron.</p>
        <p>A energia cinética perdida pelo elétron nessa frenagem é convertida diretamente em um <b>fóton de raio X</b>. Como o elétron pode perder qualquer fração de sua energia, o espectro Bremsstrahlung é <b>contínuo</b>, indo de zero até a energia máxima definida pelo <b>kVp</b>.</p>
        <div class="formula">Resumo prático: Quanto maior o kVp, mais rápidos os elétrons e maior o poder de penetração dos raios X.</div>
        <div class="clinical"><b>Balanço energético:</b> Cerca de <b>99%</b> da energia cinética dos elétrons vira <b>calor</b> por colisões coulombianas menores no ânodo, e apenas <b>~1%</b> vira radiação de freamento.</div>
      `
    },
    char: {
      title: 'Radiação Característica',
      body: `
        <p>Ocorre quando um elétron rápido do feixe incidente possui energia cinética superior à energia de ligação da <b>camada K</b> do átomo de tungstênio (<b>69,5 keV</b>) e arranca esse elétron interno por colisão.</p>
        <p>O átomo fica ionizado e instável; imediatamente, um elétron de uma camada mais externa (L ou M) salta para preencher a vacância na camada K, emitindo a diferença exata de energia na forma de um fóton de raio X com energia discreta (picos agudos no espectro).</p>
        <div class="formula">Resumo prático: Acima de 69,5 kVp (como no tórax em 115–125 kVp), o tungstênio soma energia extra ao feixe.</div>
        <div class="clinical"><b>Nos exames de tórax (115–125 kVp):</b> Como a tensão aplicada supera com folga os <b>69,5 keV</b> da camada K do tungstênio, a radiação característica <b>Kα (~59 keV)</b> e <b>Kβ (~67 keV)</b> soma-se ao feixe útil, elevando sua energia média efetiva e otimizando a penetração torácica.</div>
      `
    },
    heel: {
      title: 'Efeito Anódico (Heel Effect)',
      body: `
        <p>Como a pista focal do ânodo possui uma inclinação (bisel de ~12° a 17°), os fótons de raios X gerados em profundidade no tungstênio e emitidos em direção ao <b>lado do ânodo</b> precisam atravessar uma espessura maior do próprio material do alvo do que os fótons emitidos em direção ao <b>lado do cátodo</b>.</p>
        <p>Essa autoabsorção no calcanhar ("heel") do ânodo faz com que a intensidade do feixe de raios X seja <b>maior do lado do cátodo</b> e até 20–25% <b>menor do lado do ânodo</b>.</p>
        <div class="formula">Resumo prático: O feixe sai mais forte do lado do cátodo — posicione ali a região mais espessa do paciente.</div>
        <div class="clinical"><b>Posicionamento clínico:</b> Posiciona-se a parte mais espessa e densa da anatomia do paciente sob o <b>lado do cátodo</b> para obter densidade uniforme na radiografia.</div>
      `
    },
    pe: {
      title: 'Efeito Fotoelétrico (Absorção Total)',
      body: `
        <p>Representado pelos <b>fótons dourados</b> na Câmera 2. O fóton de raio X incidente transfere <b>toda a sua energia</b> a um elétron fortemente ligado de uma camada interna (K ou L) do átomo do tecido e <b>desaparece completamente</b> (absorção total), ejetando um <b>fotoelétron</b>.</p>
        <p>Sua probabilidade depende fortemente do <b>número atômico do tecido (como o cálcio do osso)</b> e <b>cai rapidamente quando aumentamos o kVp</b>.</p>
        <div class="formula">Resumo prático: Acontece mais no osso (cálcio) e em kVp baixo → absorção total do fóton = área branca (contraste).</div>
        <div class="clinical"><b>Impacto na imagem e na dose:</b> Como o osso rico em <b>Cálcio (Z = 20)</b> absorve muito mais fótons que o tecido mole (Z ≈ 7,4), os fótons não chegam ao detector sob o osso, gerando a <b>sombra branca (radiopaca)</b> e o alto contraste em baixo kVp, mas aumentando a dose absorvida pelo paciente.</div>
      `
    },
    compton: {
      title: 'Efeito Compton (Espalhamento Inelástico)',
      body: `
        <p>Representado pelos <b>fótons vermelhos</b> na Câmera 2. O fóton de raio X colide com um <b>elétron periférico</b> (fracamente ligado), cede apenas parte de sua energia ejetando o <b>elétron Compton</b> (verde) e continua sua trajetória desviado <b>em outra direção</b> como <b>radiação espalhada</b>.</p>
        <p>Independe praticamente do número atômico (Z), dependendo apenas da densidade eletrônica dos tecidos, e passa a dominar sobre o efeito fotoelétrico quando aumentamos o <b>kVp</b>.</p>
        <div class="formula">Resumo prático: Aumenta em kVp alto → fóton muda de direção e gera névoa cinza (Fog) que piora o contraste.</div>
        <div class="clinical"><b>Por que usar a Grade Antidifusora?</b> Os fótons vermelhos espalhados atingem o detector em direções oblíquas aleatórias, criando uma <b>névoa cinza (fog)</b> que destrói o contraste. A <b>Grade Antidifusora</b> bloqueia esses fótons inclinados antes que toquem o detector.</div>
      `
    },
    cathode: {
      title: 'Cátodo (−) · 3 Condutores & Capa Focalizadora',
      body: `
        <p>É o <b>polo negativo</b> da ampola de raios X, responsável por gerar e focalizar o feixe de elétrons. Em ampolas de foco duplo, o conjunto catódico recebe <b>3 condutores elétricos</b>: 1 condutor comum compartilhado + 1 condutor exclusivo para o <b>filamento fino</b> + 1 condutor exclusivo para o <b>filamento grosso</b>.</p>
        <p>Os filamentos ficam alojados na <b>capa focalizadora</b> (geralmente de <b>níquel ou molibdênio</b>), mantida em potencial negativo para repelir eletrostaticamente os elétrons da nuvem de carga espacial, confinando-os em um feixe estreito e direcionado exatamente para a pista focal do ânodo.</p>
        <div class="formula">Resumo prático: 3 fios no cátodo = 1 comum + 1 do foco fino (0,6 mm) + 1 do foco grosso (1,2 mm).</div>
        <div class="clinical"><b>Na prática (Bushong):</b> Sem o confinamento eletrostático da capa focalizadora, os elétrons se dispersariam por repulsão mútua, aumentando o ponto focal efetivo e degradando a nitidez geométrica (penumbra).</div>
      `
    },
    filament: {
      title: 'Filamento de Tungstênio (Fino 0,6 mm / Grosso 1,2 mm)',
      body: `
        <p>Pequenas espirais de <b>tungstênio (W, Z = 74)</b> — escolhido pelo altíssimo ponto de fusão (<b>~3.410 °C</b>) e baixa taxa de evaporação — que aquecem durante o <b>1º Estágio (Prep)</b> liberando elétrons por emissão termiônica.</p>
        <p><b>Foco Fino (0,6 mm · ≤ 200 mA):</b> produz menor penumbra geométrica e máxima resolução espacial, indicado para extremidades e ossos finos. <b>Foco Grosso (1,2 mm · 300–600 mA):</b> suporta altas correntes de tubo sem fundir o alvo, permitindo tempos curtíssimos em milissegundos.</p>
        <div class="formula">Resumo prático: Foco grosso (300 mA) permite disparos ultrarrápidos (13 ms no PA · 27 ms no Perfil), congelando o coração.</div>
        <div class="clinical"><b>Rotina de Tórax (Bontrager Cap. 2):</b> Utiliza-se <b>Foco Grosso (1,2 mm · 300 mA)</b> para atingir <b>13 ms no PA</b> e <b>27 ms no Perfil</b>, congelando o movimento involuntário do coração e vasos hilares.</div>
      `
    },
    vacuum_glass: {
      title: 'Ampola de Vidro Borossilicato (Alto Vácuo)',
      body: `
        <p>Envelope hermético de <b>vidro borossilicato (Pyrex)</b> resistente a choques térmicos, mantido <b>em alto vácuo</b> ao redor do cátodo e do ânodo giratório.</p>
        <p>O vácuo exerce duas funções críticas: impede que os elétrons acelerados colidam com moléculas de ar no trajeto (o que reduziria sua energia cinética e causaria ionização indesejada antes do ânodo) e evita a <b>oxidação/queima imediata</b> do filamento de tungstênio incandescente.</p>
        <div class="formula">Resumo prático: Sem ar dentro da ampola, os elétrons chegam inteiros ao ânodo e o filamento não queima.</div>
        <div class="clinical"><b>Vida útil e segurança (Bushong):</b> Com o uso prolongado, a vaporização de tungstênio deposita uma fina película metálica no vidro que pode favorecer arcos elétricos; a entrada de ar (ampola "gaseada") inutiliza imediatamente o tubo.</div>
      `
    },
    anode: {
      title: 'Ânodo Giratório (+) & Pista Focal de Tungstênio',
      body: `
        <p>É o <b>polo positivo</b> da ampola, composto por um disco metálico que gira a <b>~3.400 rpm</b> (ou até 10.000 rpm em alta rotação) com uma <b>pista focal chanfrada</b> de liga de tungstênio-rênio, onde os elétrons vindos do cátodo freiam bruscamente.</p>
        <p>Apenas <b>~1%</b> da energia cinética dos elétrons converte-se em <b>fótons de raios X (radiação ionizante)</b>, enquanto <b>~99%</b> dissipa-se como <b>calor (não ionizante)</b>. A rotação contínua distribui essa carga térmica por toda a circunferência da pista, impedindo a fusão localizada do tungstênio.</p>
        <div class="formula">Resumo prático: Na colisão com o ânodo, ~99% vira calor e ~1% vira raios X — girar evita derreter o disco.</div>
        <div class="clinical"><b>Por que aguardar o Prep?</b> O 1º Estágio acelera o ânodo até a rotação nominal antes do disparo; disparar com o disco parado derreteria a pista focal em frações de segundo.</div>
      `
    },
    rotor_stator: {
      title: 'Rotor de Cobre (Cu) & Estator (Motor de Indução)',
      body: `
        <p>Para girar o disco anódico a milhares de RPM dentro do alto vácuo sem perfurar o vidro, a ampola utiliza um <b>motor de indução eletromagnética</b>.</p>
        <p>O <b>estator</b> (conjunto de bobinas eletromagnéticas posicionadas <b>fora do vidro</b>) gera um campo magnético giratório que induz corrente e torque no <b>rotor cilíndrico de cobre (Cu)</b> selado dentro do pescoço da ampola. Além de girar o eixo, o cobre de alta condutividade térmica ajuda a drenar calor da haste do ânodo.</p>
        <div class="formula">Resumo prático: O estator (fora do vidro) gira o rotor de cobre (dentro do vácuo) por campo magnético.</div>
        <div class="clinical"><b>Na prática:</b> Os rolamentos do rotor operam no vácuo lubrificados a seco (prata/bissulfeto de molibdênio), e o ruído característico ouvido ao pressionar o 1º Estágio (Prep) vem justamente dessa aceleração.</div>
      `
    },
    oil: {
      title: 'Óleo Mineral Isolante (Banho Dielétrico)',
      body: `
        <p>Todo o espaço entre a ampola de vidro e a parede interna blindada do cabeçote é preenchido com <b>óleo mineral dielétrico</b> de alta pureza.</p>
        <p>Ele desempenha dupla função essencial: <b>isolamento elétrico</b> de alta tensão (impedindo arcos elétricos entre os terminais de até <b>125.000 V</b> e a carcaça metálica aterrada) e <b>resfriamento por convecção</b>, absorvendo o calor irradiado pelo ânodo e transferindo-o para a carcaça externa do cabeçote.</p>
        <div class="formula">Resumo prático: Óleo mineral = protege contra choque de alta tensão (até 125 kVp) e resfria a ampola.</div>
        <div class="clinical"><b>Proteção radiológica (RDC 611/2022):</b> A carcaça blindada de chumbo do cabeçote também retém a radiação de fuga (leakage), garantindo que o feixe útil saia apenas pela janela de berílio/colimador.</div>
      `
    },
    bellows: {
      title: 'Fole de Expansão do Óleo (Segurança Térmica)',
      body: `
        <p>Sanfona metálica flexível instalada na extremidade do cabeçote hermético. Como o óleo mineral dilata volumetricamente ao absorver o calor acumulado das exposições, o <b>fole comprime-se</b> para acomodar essa expansão sem gerar sobrepressão ou vazamento nas vedações.</p>
        <p>Em equipamentos radiológicos reais, ao atingir o limite máximo de expansão térmica, o fole aciona um <b>microinterruptor de segurança</b> que bloqueia novos disparos até o resfriamento seguro do cabeçote.</p>
        <div class="formula">Resumo prático: O óleo esquenta e dilata → o fole comprime para absorver a pressão e evitar vazamentos.</div>
        <div class="clinical"><b>Acompanhe no simulador:</b> Observe na Câmera 1 o fole comprimindo-se e a leitura de <b>Temp. do Óleo / Fole</b> no painel esquerdo durante sequências repetidas de disparo.</div>
      `
    },
    collimator: {
      title: 'Filtro de Alumínio · Espelho 45° · Colimador',
      body: `
        <p>Conjunto acoplado à janela de saída do cabeçote que molda e qualifica o feixe útil antes que ele atinja o paciente:</p>
        <p>• <b>Filtro de Alumínio (≥ 2,5 mm Al eq. — IN 90/2021):</b> endurece o feixe retendo fótons de baixíssima energia que nunca chegariam ao detector e só aumentariam a dose na pele.<br>
        • <b>Lâmpada + Espelho a 45°:</b> projeta um campo de <b>luz visível (não ionizante)</b> coincidente com o feixe invisível de raios X, permitindo centralizar o <b>Raio Central (RC) em T7</b>.<br>
        • <b>Lâminas de chumbo móveis:</b> restringem o campo à anatomia de interesse (<b>35×43 cm no PA</b> e <b>28×43 cm no Perfil</b>).</p>
        <div class="formula">Resumo prático: Colimação ajustada ao tórax = menos dose no paciente (ALARA) e menos Fog na radiografia.</div>
        <div class="clinical"><b>Qualidade e Proteção (RDC 611/2022 · IN 90/2021):</b> Colimar estritamente à caixa torácica (C7–T1 até T12–L1) reduz a dose no paciente e melhora drasticamente o contraste ao cortar o espalhamento Compton.</div>
      `
    },
    transmission: {
      title: 'Transmissão Direta (Fótons Azuis)',
      body: `
        <p>Representada pelos <b>fótons azuis</b> na Câmera 2. São fótons de raios X do feixe primário que atravessam o corpo do paciente <b>sem sofrer absorção fotoelétrica nem espalhamento Compton</b>, atingindo diretamente o receptor de imagem.</p>
        <p>Ocorre com altíssima frequência em estruturas preenchidas por ar, como os <b>campos pulmonares bem aerados</b> na 2ª inspiração profunda e a traqueia, gerando as regiões <b>escuras (radiolucentes)</b> da radiografia.</p>
        <div class="formula">Resumo prático: Passam muitos raios X pelo ar (pulmão escuro) e poucos pelo osso (branco) — é isso que forma a imagem.</div>
        <div class="clinical"><b>Diferença diagnóstica:</b> O contraste radiográfico do tórax nasce justamente do equilíbrio entre a <b>transmissão direta</b> (ar pulmonar escuro) e a <b>atenuação fotoelétrica</b> (ossos e mediastino mais claros).</div>
      `
    },
    grid: {
      title: 'Grade Antidifusora Focalizada (10:1)',
      body: `
        <p>Dispositivo posicionado entre o paciente e o receptor digital, formado por finíssimas <b>lamelas de chumbo</b> paralelas/focalizadas intercaladas por espaçadores radiotransparentes (alumínio ou fibra de carbono), com razão de grade <b>10:1</b> (altura da lamela = 10× a largura do espaço).</p>
        <p>Os fótons primários alinhados ao feixe (azuis) passam livremente pelos canais até o detector, enquanto os <b>fótons vermelhos inclinados do Efeito Compton</b> chocam-se contra as lamelas de chumbo e são absorvidos.</p>
        <div class="formula">Resumo prático: Deixa passar o raio útil reto e barra o raio torto (Compton) — obrigatória no tórax em alto kVp.</div>
        <div class="clinical"><b>Teste no simulador:</b> Desligue a Grade na aba <b>Posic.</b> e observe imediatamente o surgimento da <b>névoa cinza (fog)</b> no Preview 2D e a queda acentuada da Qualidade Diagnóstica.</div>
      `
    },
    detector_dr: {
      title: 'Receptor Digital (DR · Painel Plano 43×43 cm)',
      body: `
        <p>Detector de <b>Radiografia Digital Direta (DR)</b> de painel plano (<b>43×43 cm</b> no simulador) que captura os fótons transmitidos através do paciente e da grade, convertendo-os em sinal elétrico proporcional para reconstrução imediata da imagem.</p>
        <p>Apesar da ampla faixa dinâmica digital, o controle rigoroso da carga (<b>mAs</b>) permanece indispensável: <b>mAs baixo demais</b> gera <b>ruído quântico (moteado)</b> por falta de fótons, enquanto <b>mAs alto demais</b> causa saturação radiolúcida e <b>excesso de dose (violação ALARA)</b>.</p>
        <div class="formula">Resumo prático: Acertar o mAs evita imagem granulada (mAs baixo) e excesso de dose fora do ALARA (mAs alto).</div>
        <div class="clinical"><b>Padrão ANVISA (IN 90/2021):</b> O controle rigoroso do <b>mAs</b> impede o fenômeno de <i>dose creep</i> (aumento silencioso da dose em sistemas digitais), mantendo a exposição dentro da faixa diagnóstica ótima.</div>
      `
    },
    bucky_sid: {
      title: 'Bucky Mural (180 cm) vs. Mesa Bucky (100 cm)',
      body: `
        <p><b>Bucky Mural (Estativa Vertical · 90° · DFoFi 180 cm):</b> Obrigatório na rotina de <b>Tórax PA e Perfil Esquerdo</b> em ortostase. A grande distância foco-filme (180 cm) reduz a divergência do feixe e, somada à proximidade do coração ao receptor (PA ou Perfil Esquerdo), minimiza a <b>magnificação cardíaca</b> e permite plena descida do diafragma.</p>
        <p><b>Mesa Bucky (Horizontal · 0° · DFoFi 100 cm):</b> Utilizada em exames em decúbito dorsal (AP). No tórax, o decúbito AP afasta o coração anterior do detector (<b>DOFi ~14 cm</b>), encurta a DFoFi e eleva as vísceras abdominais contra o diafragma.</p>
        <div class="formula">Resumo prático: Maior distância do tubo (180 cm) + coração próximo ao mural = tamanho cardíaco real, sem ampliação falsa.</div>
        <div class="clinical"><b>Comparação clínica (Bontrager Cap. 2):</b> Compare no simulador o <b>Exame Padrão (Mural 180 cm)</b> com o <b>Erro 2 (Mesa AP 100 cm)</b> para visualizar a <b>cardiomegalia falsa</b>, a elevação diafragmática e a cefalização vascular.</div>
      `
    }
  };

  const SCENARIO_INFO = {
    standard: {
      badge: 'Padrão Ouro',
      isErr: false,
      html: '<b>Exame Padrão (Bontrager):</b> 2ª inspiração profunda (10–11 costelas posteriores), ortostase a 180 cm no Bucky Mural, tórax encostado no receptor, queixo erguido, dorso das mãos na região inferior dos quadris (palmas para fora), cotovelos parcialmente fletidos e ombros abaixados e rodados à frente (escápulas fora dos campos pulmonares e ápices livres).',
      logMsg: 'Cenário Padrão Ouro ATIVADO: 2ª inspiração profunda + Bucky Mural 180 cm + mãos no quadril (abdução escapular).',
      logType: 'ok'
    },
    err_exp: {
      badge: 'Erro 1 · Expiração + Rotação',
      isErr: true,
      html: '<b>Erro 1 — Sem 2ª Inspiração + Rotação PA (Bontrager):</b> Na expiração, o diafragma sobe (apenas 7–8 costelas posteriores visíveis), causando <b>bases pulmonares hipoventiladas (falsa congestão)</b> e alargamento cardíaco; somada à <b>rotação do tronco</b>, provoca <b>desalinhamento e assimetria das extremidades mediais das clavículas (articulações esternoclaviculares)</b> em relação aos processos espinhosos, distorcendo o mediastino e a simetria dos campos pulmonares.',
      logMsg: 'ERRO 1 no PA (Sem 2ª Inspiração + Rotação ~14°): 7–8 costelas, bases hipoventiladas e clavículas assimétricas/desalinhadas em relação aos processos espinhosos.',
      logType: 'warn'
    },
    err_supine: {
      badge: 'Erro 2 · Deitado 100 cm',
      isErr: true,
      html: '<b>Erro 2 — Tórax Deitado na Mesa (Decúbito AP · 100 cm):</b> Vísceras abdominais empurram o diafragma para cima, vasos migram para os ápices (cefalização) e o coração anterior fica longe do detector gerando <b>cardiomegalia falsa</b>.',
      logMsg: 'ERRO 2 (Tórax Deitado AP 100 cm): paciente posicionado em decúbito dorsal na Mesa Bucky → elevação diafragmática + cardiomegalia falsa.',
      logType: 'warn'
    },
    err_scap: {
      badge: 'Erro 3 · Escápulas + Mento',
      isErr: true,
      html: '<b>Erro 3 — Braços Soltos + Queixo Baixo:</b> Sem apoiar o dorso das mãos no quadril nem elevar o queixo no Bucky, as <b>escápulas invadem os pulmões</b> e a <b>mandíbula (mento em "U") sobrepõe</b> os ápices pulmonares.',
      logMsg: 'ERRO 3 (Braços Soltos + Queixo Baixo): escápulas invadindo os pulmões e mento cobrindo os ápices pulmonares.',
      logType: 'warn'
    }
  };

  function normalizeScenario(scen) {
    if (scen === 'err_expiration') return 'err_exp';
    if (scen === 'err_arms') return 'err_scap';
    if (scen === 'err_lat_rot') return 'err_supine';
    return SCENARIO_INFO[scen] ? scen : 'standard';
  }

  const PATHOLOGY_INFO = {
    normal: {
      badge: 'Pulmão Hígido',
      tagLabel: 'Pulmão Normal (Hígido)',
      isPath: false,
      title: 'Pulmão Normal (Padrão Hígido)',
      pa: 'Campos pulmonares simétricos com trama broncovascular periférica preservada, cúpulas diafragmáticas nítidas e seios costofrênicos em "V" agudos e livres.',
      lat: 'Espaços retroesternal e retrocardíaco radiolucentes, cúpulas nítidas e Sinal da Coluna fisiológico (T9–T12 progressivamente mais escuros).',
      conduct: 'Protocolo DR padrão: 115 kVp / 4 mAs (PA) ou 125 kVp / 8 mAs (Perfil), DFoFi 180 cm em Bucky Mural e 2ª inspiração profunda.',
      logMsg: 'Patologia: Pulmão Normal (Hígido) selecionado — anatomia pleuropulmonar preservada.'
    },
    pneumonia: {
      badge: 'Pneumonia (LID)',
      tagLabel: 'Patologia: Pneumonia (Lobo Inf. Dir.)',
      isPath: true,
      title: 'Pneumonia Alveolar (Lobo Inferior Direito)',
      pa: 'Consolidação alveolar heterogênea ("algodonosa") na base pulmonar direita com broncogramas aéreos (brônquios escuros ramificados) e apagamento parcial da cúpula diafragmática direita.',
      lat: 'Consolidação póstero-inferior sobre T9–T12 apagando o terço posterior do hemidiafragma direito, produzindo Sinal da Coluna Positivo (vértebras inferiores mais brancas) e broncogramas aéreos.',
      conduct: 'Realizar PA + Perfil Esquerdo com alta tensão (115–125 kVp · 4 mAs PA / 8 mAs Perfil) sem subexposição para localizar a consolidação no LID.',
      logMsg: 'Patologia ATIVA: Pneumonia (Lobo Inferior Dir.) — consolidação alveolar basal, broncograma aéreo e Sinal da Coluna positivo no Perfil.'
    }
  };

  function normalizePathology(pat) {
    return PATHOLOGY_INFO[pat] ? pat : 'normal';
  }

  function distToSeg(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-9) return Math.hypot(px - x1, py - y1);
    const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function resetStats(state) {
    state.stats = { emitted: 0, filtered: 0, pe: 0, peBone: 0, compton: 0, grid: 0, detected: 0 };
    return state.stats;
  }

  function getMa(state) {
    return state.ma || (state.focus === 'fine' ? 150 : 400);
  }

  function createInitialState() {
    const st = {
      kvp: 115, ma: 300, mas: 4, focus: 'coarse', grid: true, labels: true, timeScale: 1,
      receptor: 'wall',            // 'table' = Mesa Bucky (Vertical 0°) | 'wall' = Bucky Mural (Horizontal 90°)
      region: 'thorax_pa',         // 'thorax_pa' | 'thorax_lat' (Bontrager Cap. 2)
      clinicalScenario: 'standard', // 'standard' | 'err_exp' | 'err_supine' | 'err_scap'
      pathology: 'normal',         // 'normal' | 'pneumonia'
      buckyPos: 43,                // posição longitudinal do centro do tórax (T7 = +43 cm)
      currentBuckyPos: 43,         // posição interpolada da bandeja Bucky (cm)
      tubeAngle: 90,               // ângulo alvo do cabeçote no eixo Z (-45° a +90°, passo 0.5°)
      currentAngle: 90,            // ângulo físico interpolado do cabeçote (graus)
      tubePos: 43,                 // posição longitudinal da coluna no trilho superior (-95 cm a +95 cm)
      currentTubePos: 43,          // posição longitudinal interpolada (cm)
      colX: 35,                    // Colimação Longitudinal (X) em cm (8 cm a 43 cm, padrão Tórax PA 35 cm)
      colZ: 43,                    // Colimação Transversal (Z) em cm (8 cm a 43 cm, padrão Tórax PA 43 cm)
      currentColX: 35,             // abertura longitudinal interpolada (cm)
      currentColZ: 43,             // abertura transversal interpolada (cm)
      lockRC: false,               // Travar RC no Centro Anatômico (auto-centralizar coluna ao angular)
      sid: 180,                    // DFoFi / SID em cm (100 cm a 180 cm; telerradiografia de tórax = 180 cm)
      currentSid: 180,             // DFoFi interpolado (cm)
      activeCam: 2,                // 0 = Interior da Ampola | 1 = Paciente | 2 = Visão Geral da Sala
      phase: 'standby',            // standby | prep | ready | exposing
      filament: 0.12, filamentTarget: 0.12,
      rotor: 0, rotorTarget: 0,
      heat: 0, oilTemp: 28.0, readyTime: 0, impactGlow: 0,
      cleanView: false,
      liteMode: false,             // Modo Leve (desativa Bloom e limita pixelRatio para máxima fluidez)
      ecoMode: false,              // Auto-ativado em telas mobile/touch (≤ 900px ou maxTouchPoints > 0)
      expElapsed: 0, expDuration: 1, expHU: 0,
      stats: null,
  };
    st.emitAcc = 0;
    st.eAcc = 0;
    resetStats(st);
    return st;
  }

  const _mu = { pe: 0, c: 0 };
  function muAt(E, m, out = _mu) {
    const r = 30 / E, r3 = r * r * r;
    const kn = Math.max(0.6, 1 - (E - 30) / 320);
    if (m === 2) { out.pe = 1.8 * r3; out.c = 0.345 * kn; }
    else { out.pe = 0.15 * r3; out.c = 0.19 * kn; }
    return out;
  }
  /** Verifica se a coordenada local (x, y, z) em patient pertence ao esqueleto humano de 1,72 m */
  function isBone(x, y, z) {
    // 1. Crânio, Mandíbula Anatômica (mento, corpo, gônio, ramos/ATM) e Coluna Cervical (x = 2,85 a 4,26)
    if (x >= 2.85) {
      const az = Math.abs(z);
      if (x >= 3.50) {
        const dx = (x - 3.87) / 0.40, dy = (y - 0.02) / 0.34, dz = z / 0.30;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 <= 1.0 && d2 >= 0.42) return true; // calota craniana + base temporal/maxila
      }
      // Corpo horizontal da mandíbula, protuberância mentoniana e alvéolos dentários (arco parabólico em U)
      if (x >= 3.36 && x <= 3.53 && y >= 0.04 && y <= 0.27 && az <= 0.17) {
        const yArch = 0.248 - 0.72 * (az / 0.16) * (az / 0.16);
        if (Math.abs(y - yArch) <= 0.030) return true;
      }
      // Ângulo goníaco e ramos ascendentes da mandíbula (processos coronóide e condilar / ATM)
      if (x >= 3.42 && x <= 3.69 && y >= 0.01 && y <= 0.15 && az >= 0.145 && az <= 0.205) {
        return true;
      }
      return (y + 0.06) * (y + 0.06) + z * z <= 0.10 * 0.10; // coluna cervical C1-C7
    }
    // 2. Tórax, Cíngulo do Membro Superior (Clavícula + Escápula) e Úmero (x = 1,40 a 2,85)
    if (x >= 1.40) {
      const az = Math.abs(z);
      if ((y + 0.14) * (y + 0.14) + z * z <= 0.12 * 0.12) return true; // coluna torácica
      if (x >= 1.72 && x <= 2.68 && Math.abs(y - 0.25) <= 0.035 && az <= 0.075) return true; // esterno
      if (Math.abs(x - 2.73) <= 0.06 && Math.abs(y - 0.19) <= 0.08 && az <= 0.82) return true; // clavículas e art. AC/EC
      // Escápula posterior (entre x = 2,10 e 2,76, z = 0,32 a 0,86)
      if (x >= 2.10 && x <= 2.76 && az >= 0.32 && az <= 0.86 && Math.abs(y + 0.12) <= 0.16) return true;
      // Cabeça e Diáfise do Úmero (z ~ ±0,89, x = 1,40 a 2,76)
      if (Math.hypot(y + 0.02, az - 0.89) <= (x > 2.52 ? 0.12 : 0.072)) return true;
      // Arcos costais periódicos na parede torácica
      const ribPhase = Math.sin((x - 1.50) * 26.5);
      const rShell = Math.hypot(y / 0.24, z / 0.56);
      if (ribPhase > 0.45 && rShell >= 0.78 && rShell <= 1.04) return true;
      return false;
    }
    // 3. Coluna Lombar L1–L5 (x = 0,50 a 1,45)
    if (x >= 0.50) {
      const inVert = (y + 0.11) * (y + 0.11) + z * z <= 0.15 * 0.15;
      const inTransv = Math.abs(y + 0.14) <= 0.035 && Math.abs(z) <= 0.24 && Math.sin((x - 0.55) * 17) > 0.1;
      return inVert || inTransv;
    }
    // 4. Pelve / Quadril (x = -0,28 a 0,50)
    if (x >= -0.28) {
      if (x >= -0.05 && Math.abs(y + 0.12) <= 0.08 && Math.abs(z) <= 0.20) return true; // sacro
      const az = Math.abs(z);
      if (az >= 0.16 && az <= 0.56 && Math.abs(y) <= 0.20) return true; // ilíacos + acetábulos + cabeças femorais
      return false;
    }
    // 5. Membros Inferiores: Fêmures Direito (z = +0,32) e Esquerdo (z = -0,32), Joelhos e Tíbias (x = -4,30 a -0,28)
    const dzLeg = Math.abs(z) - 0.32;
    const r2 = y * y + dzLeg * dzLeg;
    if (x >= -2.20) {
      if (r2 <= BONE.rShaft * BONE.rShaft) {
        return !(Math.abs(x + 1.20) < BONE.halfLen * 0.75 && r2 < BONE.rMarrow * BONE.rMarrow);
      }
      return Math.abs(x + 2.08) <= 0.18 && r2 <= 0.21 * 0.21;
    }
    return r2 <= 0.11 * 0.11; // tíbia/fíbula/pés
  }
  /** 0 = ar, 1 = tecido mole, 2 = osso (suporta o adulto de 1,72 m em PA 180°, Perfil Esquerdo +90° ou na Mesa Bucky) */
  function materialAt(x, y, z, engine3d) {
    let lx, ly, lz;
    if (engine3d && engine3d.bodyPostureGroup && engine3d._patLocal) {
      engine3d._patLocal.set(x, y, z);
      engine3d.bodyPostureGroup.worldToLocal(engine3d._patLocal);
      lx = engine3d._patLocal.x; ly = engine3d._patLocal.y; lz = engine3d._patLocal.z;
    } else {
      lx = x; ly = y - PATIENT.cy; lz = z;
    }
    if (Math.abs(lx) > PATIENT.hx || Math.abs(ly) > PATIENT.hy || Math.abs(lz) > PATIENT.hz) return 0;
    // Contorno anatômico externo do corpo adulto por região:
    if (lx > 2.85) {
      const maxZ = lx > 3.35 ? 0.44 : 0.28;
      if (Math.abs(lz) > maxZ || Math.abs(ly) > 0.42) return 0;
    } else if (lx >= -0.35) {
      if (Math.abs(lz) > 0.98 || Math.abs(ly) > 0.44) return 0;
    } else {
      const dzLeg = Math.abs(lz) - 0.32;
      if (dzLeg * dzLeg + ly * ly > 0.32 * 0.32) return 0;
    }
    return isBone(lx, ly, lz) ? 2 : 1;
  }
  /** Espectro de Kramers filtrado (2,5 mm Al) + linhas K do tungstênio. Índice = keV. */
  function computeSpectrum(kvp) {
    const s = new Float32Array(151);
    let bmax = 0;
    for (let E = 1; E <= 150; E++) {
      if (E >= kvp) break;
      const muAl = 2.7 * (0.15 + 25000 / (E * E * E));
      s[E] = ((kvp - E) / E) * Math.exp(-muAl * 0.25);
      bmax = Math.max(bmax, s[E]);
    }
    if (kvp > 69.5) {
      const ka = bmax * 2.2 * Math.pow(Math.min(1, (kvp - 69.5) / 50), 1.3);
      s[59] += ka; s[67] += ka * 0.3;
    }
    return s;
  }
  /** Espectro bruto na pista de tungstênio (antes do Filtro de Alumínio), rico em fótons de baixíssima energia */
  function computeRawSpectrum(kvp) {
    const s = new Float32Array(151);
    let bmax = 0;
    for (let E = 6; E <= 150; E++) {
      if (E >= kvp) break;
      const muBe = 1.85 * (0.12 + 1800 / (E * E * E)); // apenas janela fina de berílio
      s[E] = ((kvp - E) / E) * Math.exp(-muBe * 0.08);
      if (E >= 15) bmax = Math.max(bmax, s[E]);
    }
    if (kvp > 69.5) {
      const ka = bmax * 1.9 * Math.pow(Math.min(1, (kvp - 69.5) / 50), 1.3);
      s[59] += ka; s[67] += ka * 0.3;
    }
    return s;
  }

  function blurPreviewBuffer(buf, tmp, w, h, sigma) {
    if (sigma <= 0.22) return;
    const r = Math.min(8, Math.ceil(sigma * 2.6));
    const ker = new Float32Array(2 * r + 1);
    let sum = 0;
    for (let i = -r; i <= r; i++) {
      const v = Math.exp(-(i * i) / (2 * sigma * sigma));
      ker[i + r] = v;
      sum += v;
    }
    for (let i = 0; i < ker.length; i++) ker[i] /= sum;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let acc = 0;
        for (let k = -r; k <= r; k++) {
          const xx = x + k < 0 ? 0 : (x + k >= w ? w - 1 : x + k);
          acc += buf[row + xx] * ker[k + r];
        }
        tmp[row + x] = acc;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let acc = 0;
        for (let k = -r; k <= r; k++) {
          const yy = y + k < 0 ? 0 : (y + k >= h ? h - 1 : y + k);
          acc += tmp[yy * w + x] * ker[k + r];
        }
        buf[y * w + x] = acc;
      }
    }
  }

  /**
   * Renderização Radiográfica Modular de Alta Definição — Tórax Perfil Esquerdo (Bontrager Cap. 2):
   * Lado esquerdo encostado no Bucky Mural, braços elevados acima da cabeça, esterno em perfil anterior (esq.),
   * espaço retroesternal e espaço retrocardíaco radiolucentes, silhueta cardíaca em gota + arco aórtico em "bengala" + hilo ramificado + traqueia/brônquio en face,
   * massa cervicotorácica radiopaca no topo estreitando os ápices, seio costofrênico posterior agudo em "V" à esquerda sobre abdome homogêneo
   * e gradiente realista em T1–T12 à esquerda (T1–T4 brancos → T5–T8 médios → T9–T12 progressivamente escuros · "Sinal da Coluna", Fig. 2.59 do Bontrager).
   */
  function computeThoraxLatPixel(nxPhantom, nySoft, nxBone, nyBone, cosObl, edgeSharp, isPoorInsp = false, isExpErr = false, isLatRotErr = false, isArmsErr = false, pathology = 'normal', thoraxMotionBlurPx = 0) {
    let inSoft = 0, softThickness = 0, mediastinumDensity = 0, vascularDensity = 0;
    let inBone = 0, fracRadiolucency = 0, lungAirFrac = 0;

    const trabWave = Math.sin(nxBone * 72 + nyBone * 64) * Math.cos(nxBone * 58 - nyBone * 70);

    // 1. Contorno de Partes Moles (Orientação Bontrager Fig. 2.59/2.60: Posterior/Coluna = ESQUERDA -x, Anterior/Esterno = DIREITA +x)
    //    Parede anterior desce em rampa oblíqua suave à direita (manúbrio em nx ~ +0,30 até xifoide/tórax inferior em nx ~ +0,54)
    const tAntRamp = clamp((nySoft + 0.56) / 0.86, 0, 1);
    const neckTapPost = nySoft < -0.52 ? clamp((-0.52 - nySoft) / 0.42, 0, 1) : 0;
    const neckTapAnt  = nySoft < -0.56 ? clamp((-0.56 - nySoft) / 0.38, 0, 1) : 0;
    const postChestX = -0.58 + 0.21 * Math.pow(neckTapPost, 1.4) - 0.045 * Math.exp(-Math.pow((nySoft + 0.04) / 0.44, 2));
    const antChestX  = (0.345 + 0.195 * Math.pow(tAntRamp, 0.85)) - 0.125 * Math.pow(neckTapAnt, 1.35) + 0.015 * Math.exp(-Math.pow((nySoft - 0.08) / 0.36, 2));
    const dPost = postChestX - nxPhantom;
    const dAnt  = nxPhantom - antChestX;
    const dTop  = -0.90 - nySoft;
    const dBot  = nySoft - 0.90;
    const softDist = Math.max(dPost, dAnt, dTop, dBot);
    inSoft = clamp(0.5 - softDist / edgeSharp, 0, 1);

    const torsoCenter = (postChestX + antChestX) * 0.5;
    const torsoHalf = Math.max(0.18, (antChestX - postChestX) * 0.5);
    const xRelBody = clamp((nxPhantom - torsoCenter) / torsoHalf, -1, 1);
    softThickness = inSoft * (0.94 + 0.26 * Math.sqrt(clamp(1 - xRelBody * xRelBody, 0, 1))) / cosObl;

    // Massa radiopaca cervicotorácica e dos ombros/cintura escapular no topo (nyBone < -0.35, mais intensa no canto superior esquerdo e central-superior)
    if (inSoft > 0.05 && nyBone < -0.20) {
      const yShFront = -0.38 + 0.16 * clamp((0.12 - nxBone) / 0.58, 0, 1);
      const shDepth = clamp((yShFront - nyBone) / 0.24, 0, 1);
      const shLatBias = clamp((0.28 - nxBone) / 0.62, 0.28, 1.0);
      const shoulderMass = Math.pow(shDepth, 0.85) * shLatBias * inSoft;
      if (shoulderMass > 0) {
        softThickness += 0.68 * shoulderMass;
        mediastinumDensity = Math.max(mediastinumDensity, 0.66 * shoulderMass);
        inBone = Math.max(inBone, 0.44 * shoulderMass);
      }
    }

    // 2. Cúpulas Diafragmáticas (Mais altas anteriormente à direita, inclinando-se até seio costofrênico posterior em "V" profundo e agudo à esquerda)
    const diaLift = isPoorInsp ? -0.15 : 0.0;
    const tPostAnt = clamp((nxBone + 0.47) / 0.90, 0, 1); // 0 = posterior (esquerda), 1 = anterior (direita)
    const tFromAnt = 1.0 - tPostAnt;
    const rotPeakShift = isLatRotErr ? 0.14 : 0.0;
    const yDiaRight = 0.165 + diaLift + 0.048 * Math.pow((tFromAnt - (0.28 - rotPeakShift * 0.5)), 2) * 3.5 + 0.24 * Math.pow(Math.max(0, tFromAnt - 0.56) / 0.44, 1.50);
    const yDiaLeft  = yDiaRight + (isLatRotErr ? 0.095 : 0.050) + (isLatRotErr ? 0.038 : 0.014) * Math.sin((tFromAnt + rotPeakShift) * Math.PI);

    // Borda da caixa pulmonar interna em perfil: ápice estreitado pela massa dos ombros e parede posterior até o "V" agudo em x ~ -0,46
    const tStRamp = clamp((nyBone + 0.54) / 0.82, 0, 1);
    const xSternum = 0.295 + 0.175 * Math.pow(tStRamp, 0.85);
    const xLungPost = -0.46 + 0.20 * Math.pow(clamp((-0.34 - nyBone) / 0.34, 0, 1), 1.45);
    const xLungAnt  = (xSternum - 0.022) - 0.07 * Math.pow(clamp((-0.36 - nyBone) / 0.30, 0, 1), 1.5);
    const yLungTop  = -0.56 + 0.26 * Math.pow(clamp(Math.abs(nxBone - 0.06) / 0.26, 0, 1), 1.75);

    if (nxBone >= xLungPost - 0.015 && nxBone <= xLungAnt + 0.015 && nyBone >= yLungTop && nyBone <= yDiaLeft + 0.05) {
      const edgeEnv = clamp(Math.min(nxBone - xLungPost, xLungAnt - nxBone, nyBone - yLungTop) / 0.024, 0, 1);
      const diaEnvR = clamp((yDiaRight - nyBone) / 0.026, 0, 1);
      const diaEnvL = clamp((yDiaLeft - nyBone) / 0.026, 0, 1);
      // Pulmão esquerdo desce até yDiaLeft preenchendo o seio costofrênico posterior agudo
      const diaEnv = 0.70 * diaEnvR + 0.30 * diaEnvL;

      // Aeração progressiva (ápices estreitos mais atenuados pela massa escapular → bases e espaços retroesternal/retrocardíaco bem escuros)
      const lowerLungBoost = clamp((nyBone + 0.34) / 0.68, 0.62, 1.22) * (isPoorInsp ? 0.76 : 1.0);
      lungAirFrac = clamp(0.82 * edgeEnv * diaEnv * lowerLungBoost, 0, 0.95);

      // Espaço Retroesternal bem escuro atrás da rampa do esterno (nxBone > +0.11..+0.42) e Espaço Retrocardíaco escuro (-0.42 < nxBone < +0.02)
      const retroSternal = (nxBone > 0.11 && nxBone < xLungAnt - 0.01 && nyBone > -0.44 && nyBone < 0.02) ? 0.19 : 0;
      const retroCardiac = (nxBone > -0.42 && nxBone < 0.02 && nyBone > -0.02 && nyBone < yDiaRight - 0.02) ? 0.17 : 0;
      lungAirFrac = clamp(lungAirFrac + retroSternal + retroCardiac, 0, 0.98);

      // Hilo pulmonar suave e trama broncovascular ramificada (centro hilar em nx ~ -0.02, ny ~ -0.09)
      const radHilo = Math.hypot((nxBone + 0.02) * 1.1, nyBone + 0.09);
      const vBranch = 0.5 + 0.5 * Math.sin(Math.atan2(nyBone + 0.09, nxBone + 0.02) * 11 + radHilo * 18);
      const latVesselSharp = thoraxMotionBlurPx > 0 ? clamp(1 - thoraxMotionBlurPx * 0.24, 0.40, 1) : 1;
      vascularDensity = clamp(Math.exp(-radHilo * 3.1) * (0.24 + 0.18 * vBranch) * edgeEnv * diaEnv * latVesselSharp, 0, 0.50);
      mediastinumDensity = Math.max(mediastinumDensity, 0.22 * Math.exp(-Math.pow(radHilo / 0.095, 2)) * edgeEnv);

      // Patologia no Tórax Perfil Esquerdo: Pneumonia LID (póstero-inferior)
      if (pathology === 'pneumonia') {
        const tFiss = clamp((nyBone + 0.22) / (yDiaRight + 0.22), 0, 1);
        const fissureX = -0.32 + 0.44 * tFiss;
        const flocLat = 0.085 * Math.sin(nxBone * 30 + nyBone * 22) + 0.055 * Math.cos(nxBone * 48 - nyBone * 38);
        const dxPnL = (nxBone - (-0.21)) / 0.24;
        const dyPnL = (nyBone - (yDiaRight - 0.10)) / 0.175;
        const radPnL = Math.hypot(dxPnL, dyPnL) - flocLat;
        const pnFissureMask = clamp((fissureX + 0.025 - nxBone) / 0.048, 0, 1);
        const pnPostMask = clamp((nxBone - (-0.48)) / 0.055, 0, 1);
        const pnBotMask = clamp((yDiaRight + 0.022 - nyBone) / 0.036, 0, 1);
        const alveolarTex = 0.80 + 0.20 * Math.sin(nxBone * 52 + 0.7) * Math.cos(nyBone * 46);
        let pnLatDens = clamp((1.06 - radPnL) / 0.56, 0, 1) * pnFissureMask * pnPostMask * pnBotMask * alveolarTex;
        if (pnLatDens > 0.12) {
          const dBrL = Math.min(
            distToSeg(nxBone, nyBone, -0.08, -0.05, -0.25, yDiaRight - 0.15),
            distToSeg(nxBone, nyBone, -0.20, yDiaRight - 0.12, -0.34, yDiaRight - 0.04),
            distToSeg(nxBone, nyBone, -0.17, yDiaRight - 0.10, -0.15, yDiaRight - 0.03)
          );
          const brLat = clamp(1 - dBrL / 0.0095, 0, 1) * clamp((pnLatDens - 0.18) / 0.35, 0, 1);
          pnLatDens *= (1 - 0.84 * brLat);
          lungAirFrac = Math.max(lungAirFrac * (1 - 0.72 * pnLatDens), 0.78 * brLat);
          mediastinumDensity = Math.max(mediastinumDensity, 0.62 * pnLatDens);
        }
      }
    }

    // Abdome subdiafragmático homogêneo e radiopaco/branco (abaixo das cúpulas diafragmáticas)
    if (inSoft > 0.05 && nyBone > yDiaRight + 0.005) {
      const abdDepth = clamp((nyBone - (yDiaRight + 0.005)) / 0.042, 0, 1);
      softThickness += 0.66 * abdDepth * inSoft;
      mediastinumDensity = Math.max(mediastinumDensity, 0.64 * abdDepth * inSoft);
    }

    // Bolha Gástrica (ar subdiafragmático esquerdo abaixo da cúpula esquerda, nx ~ +0.05)
    const gasD = Math.hypot((nxBone - 0.05) / 0.11, (nyBone - (yDiaLeft + 0.085)) / 0.062);
    if (gasD < 1.05 && nyBone > yDiaLeft + 0.028) {
      const gMask = clamp((1.05 - gasD) / 0.18, 0, 1);
      lungAirFrac = Math.max(lungAirFrac, 0.64 * gMask);
      softThickness *= (1 - 0.40 * gMask);
      mediastinumDensity *= (1 - 0.68 * gMask);
    }

    // Traqueia oblíqua radiolucente descendo até o hilo (nx +0.06 no topo até -0.02 no hilo)
    // Em expiração (isExpErr), funde-se ao tom cinza natural do mediastino superior (vestígio mínimo, sem parede nem pino branco)
    const xTrach = 0.06 - 0.08 * clamp((nyBone + 0.80) / 0.68, 0, 1);
    const trachBotY = isExpErr ? -0.14 : -0.12;
    const trachMaxD = isExpErr ? 0.032 : 0.036;
    const trachLumW = isExpErr ? 0.017 : 0.021;
    if (nyBone > -0.82 && nyBone < trachBotY) {
      const dTr = Math.abs(nxBone - xTrach);
      if (dTr < trachMaxD) {
        const tWall = Math.exp(-Math.pow((dTr - (isExpErr ? 0.022 : 0.027)) / 0.008, 2));
        const tLumen = Math.exp(-Math.pow(dTr / trachLumW, 2));
        const airwayLucency = tLumen * (isExpErr ? 0.05 : 0.62);
        lungAirFrac = Math.max(lungAirFrac, airwayLucency);
        if (!isExpErr) mediastinumDensity = Math.max(mediastinumDensity, 0.20 * tWall);
      }
    }
    // Pequeno anel bronquial escuro (brônquio principal en face) na extremidade inferior da traqueia (nx ~ -0.02, ny ~ -0.12)
    const bronchusHole = Math.hypot(nxBone + 0.02, nyBone + 0.12);
    const bronchRad = isExpErr ? 0.019 : 0.024;
    if (bronchusHole < bronchRad) {
      const brLuc = (isExpErr ? 0.05 : 0.74) * (1 - bronchusHole / bronchRad);
      lungAirFrac = Math.max(lungAirFrac, brLuc);
    } else if (!isExpErr && bronchusHole < 0.034) {
      const wallEnv = 1 - Math.abs(bronchusHole - 0.027) / 0.007;
      mediastinumDensity = Math.max(mediastinumDensity, 0.24 * Math.max(0, wallEnv));
    }

    // 3. Silhueta Cardíaca em Gota com bordas suaves (apoiada no terço anterior do diafragma; ampliada em 1,34× no Erro 2 com DOFi 14 cm)
    const latHeartScale = isLatRotErr ? 1.34 : 1.0;
    const hx0 = isLatRotErr ? 0.15 : 0.22;
    const hy0 = 0.14;
    const hdx = nxBone - hx0;
    const hdy = nyBone - hy0;
    const hu = hdx * 0.89 - hdy * 0.45;
    const hv = hdx * 0.45 + hdy * 0.89;
    const hTapTop = 1.0 - 0.20 * clamp(-hdy / 0.22, -0.35, 1.0);
    const heartD = Math.hypot(hu / (0.185 * hTapTop * latHeartScale), hv / (0.180 * latHeartScale));
    if (heartD < 1.08 && nxBone <= antChestX - 0.04) {
      const hMask = Math.pow(clamp((1.08 - heartD) / (0.24 + 0.14 * thoraxMotionBlurPx), 0, 1), 1.15);
      const hDome = Math.sqrt(clamp(1 - Math.min(1, heartD * heartD), 0, 1));
      mediastinumDensity = Math.max(mediastinumDensity, ((isLatRotErr ? 0.56 : 0.42) + 0.28 * hDome) * hMask);
      lungAirFrac *= (1 - (isLatRotErr ? 0.76 : 0.64) * hMask);
    }

    // Arco Aórtico em curvatura aberta de "bengala" (aorta ascendente -> crista +0.02,-0.27 -> aorta descendente -0.20 anterior à coluna)
    let dAorta = 1.0;
    if (nyBone <= -0.155 && nyBone >= -0.32 && nxBone >= -0.24 && nxBone <= 0.18) {
      const rEll = Math.hypot((nxBone + 0.03) / 0.16, (nyBone + 0.155) / 0.115);
      dAorta = Math.min(dAorta, Math.abs(rEll - 1.0) * 0.135);
    }
    if (nyBone > -0.155 && nyBone <= 0.03 && nxBone > 0.05 && nxBone < 0.23) {
      const xAsc = 0.13 + 0.12 * (nyBone + 0.155);
      dAorta = Math.min(dAorta, Math.abs(nxBone - xAsc));
    }
    if (nyBone > -0.155 && nyBone <= 0.34 && nxBone > -0.28 && nxBone < -0.12) {
      const xDesc = -0.19 - 0.03 * ((nyBone + 0.155) / 0.50);
      dAorta = Math.min(dAorta, Math.abs(nxBone - xDesc));
    }
    if (dAorta < 0.044) {
      const aEnv = Math.pow(clamp(1 - dAorta / 0.044, 0, 1), 1.45);
      mediastinumDensity = Math.max(mediastinumDensity, 0.26 * aEnv);
      lungAirFrac *= (1 - 0.18 * aEnv);
    }

    // Borda fina das cúpulas diafragmáticas (direita contínua até o esterno; esquerda silhuetada anteriormente pelo coração)
    if (nxBone > xLungPost && nxBone < xLungAnt) {
      const pneuEffaceR = (pathology === 'pneumonia' && nxBone < 0.02) ? 0.12 : 1.0;
      if (Math.abs(nyBone - yDiaRight) < (isLatRotErr ? 0.019 : 0.015) && pneuEffaceR > 0.4) {
        mediastinumDensity = Math.max(mediastinumDensity, (isLatRotErr ? 0.58 : 0.45) * pneuEffaceR);
      }
      if (Math.abs(nyBone - yDiaLeft) < (isLatRotErr ? 0.019 : 0.015) && (isLatRotErr || nxBone < 0.12)) {
        mediastinumDensity = Math.max(mediastinumDensity, isLatRotErr ? 0.54 : (pathology === 'pneumonia' ? 0.44 : 0.40));
      }
    }

    // 4. Esterno em Rampa Oblíqua à DIREITA (Manúbrio em +0.295 descendo suavemente até o corpo inferior em +0.46)
    if (nyBone > -0.46 && nyBone < 0.14) {
      const dSt = Math.abs(nxBone - xSternum);
      const wSt = 0.019;
      if (dSt < wSt + edgeSharp) {
        const stM = clamp(0.5 - (dSt - wSt) / edgeSharp, 0, 1);
        const rSt = dSt / wSt;
        inBone = Math.max(inBone, (rSt > 0.52 ? 0.88 : 0.66) * stM);
      }
    }

    // 5. Coluna Torácica na Margem Posterior Esquerda (nxBone entre -0.52 e -0.24 · "Sinal da Coluna / Spine Sign" Fig. 2.59)
    //    T1–T4 (superiores) = branco forte; T5–T8 (médias) = cinza médio; T9–T12 (inferiores) = progressivamente mais escuras rumo ao diafragma
    if (nyBone > -0.62 && nyBone < yDiaRight + 0.04 && nxBone >= -0.52 && nxBone <= -0.24) {
      const kyphX = -0.345 - 0.042 * Math.sin(clamp((nyBone + 0.60) / 1.02, 0, 1) * Math.PI);
      const vPeriod = 0.086;
      const vPhase = ((nyBone + 0.62) % vPeriod) / vPeriod;
      const isDisc = vPhase < 0.18 || vPhase > 0.88;
      const tVertY = clamp((nyBone + 0.56) / 0.94, 0, 1);
      const spineSignBoost = pathology === 'pneumonia' ? 0.56 * clamp((tVertY - 0.42) / 0.46, 0, 1) : 0;
      const spineSignAtten = clamp(1.18 - 0.84 * Math.pow(tVertY, 0.90) + spineSignBoost, 0.30, 1.18);
      const upperScapMask = clamp((0.46 - tVertY) / 0.46, 0, 1);

      const dVertX = Math.abs(nxBone - kyphX);
      const vertHalfW = 0.058;
      if (dVertX < vertHalfW + edgeSharp) {
        const vMask = clamp(0.5 - (dVertX - vertHalfW) / edgeSharp, 0, 1);
        if (!isDisc) {
          const endPlate = (vPhase < 0.25 || vPhase > 0.80) ? 0.92 : (0.64 + 0.05 * trabWave);
          inBone = Math.max(inBone, endPlate * spineSignAtten * vMask);
          mediastinumDensity = Math.max(mediastinumDensity, 0.42 * upperScapMask * vMask);
        } else {
          fracRadiolucency = Math.max(fracRadiolucency, 0.28 * vMask);
        }
      }
      // Canal medular e Processos Espinhosos posteriores (-0.51 .. kyphX - 0.068)
      if (nxBone < kyphX - 0.068 && nxBone > Math.max(-0.515, kyphX - 0.145) && !isDisc) {
        inBone = Math.max(inBone, 0.50 * spineSignAtten);
      }
    }

    // 6. Arcos Costais Posteriores (esquerda) e Oblíquos para Anterior (direita), duplicados se houver rotação no Erro 2
    if (nxBone > -0.51 && nxBone < xLungAnt + 0.02 && nyBone > -0.58 && nyBone < 0.46) {
      for (let side = 0; side < 2; side++) {
        const phaseOffset = side * (isLatRotErr ? 0.048 : 0.022);
        const sideShiftX = isLatRotErr ? (side === 0 ? 0.035 : -0.045) : 0.0;
        const postLimX = -0.40 + sideShiftX;
        for (let r = 0; r < 11; r++) {
          const tRib = clamp((nxBone - postLimX) / 0.82, 0, 1);
          const yRib = -0.54 + r * 0.082 + phaseOffset + 0.25 * Math.pow(tRib, 1.15);
          const dRib = Math.abs(nyBone - yRib);
          const wRib = isLatRotErr ? 0.0185 : 0.017;
          if (dRib < wRib && nxBone > postLimX - 0.02 && nxBone < xLungAnt) {
            const rEdge = dRib / wRib;
            const ribCort = (rEdge > 0.62 ? (isLatRotErr ? 0.64 : 0.48) : 0.32) * (side === 0 ? 1.0 : (isLatRotErr ? 0.94 : 0.76));
            inBone = Math.max(inBone, ribCort * clamp((wRib - dRib) / edgeSharp, 0, 1));
          }
        }
        // Dupla linha cortical posterior dos arcos costais desalinhados à ESQUERDA no Perfil Direito Rodado (Erro 2)
        if (isLatRotErr && nyBone > -0.50 && nyBone < 0.38) {
          const postArcX = (side === 0 ? -0.395 : -0.475) - 0.022 * Math.sin(clamp((nyBone + 0.50) / 0.88, 0, 1) * Math.PI);
          const dPostArc = Math.abs(nxBone - postArcX);
          if (dPostArc < 0.016) {
            inBone = Math.max(inBone, 0.72 * clamp((0.016 - dPostArc) / edgeSharp, 0, 1));
          }
        }
      }
    }

    // 7. Erro 3 (Braços Abaixados no Perfil): Úmero Único Espesso Sobreposto + Partes Moles dos Braços
    //    (No Padrão Ouro os braços ficam elevados fora do tórax — sem anel branco artificial no topo!)
    if (isArmsErr) {
      if (nyBone >= -0.58 && nyBone <= 0.38 && nxBone >= -0.14 && nxBone <= 0.36) {
        const armSoftCenter = 0.10 + 0.045 * ((nyBone + 0.58) / 0.96);
        const dArmSoft = Math.abs(nxBone - armSoftCenter);
        if (dArmSoft < 0.21) {
          const softEnv = Math.pow(1 - dArmSoft / 0.21, 0.75) * clamp((0.38 - nyBone) / 0.12, 0, 1);
          softThickness += 0.58 * softEnv;
          mediastinumDensity = Math.max(mediastinumDensity, 0.38 * softEnv);
          lungAirFrac *= (1 - 0.62 * softEnv);
        }
        const headX = 0.07;
        const headY = -0.43;
        const dHead = Math.hypot((nxBone - headX) / 0.115, (nyBone - headY) / 0.115);
        if (dHead < 1.05) {
          const hCort = dHead > 0.72 ? 0.93 : 0.72;
          inBone = Math.max(inBone, hCort * clamp((1.05 - dHead) / edgeSharp, 0, 1));
          lungAirFrac *= 0.22;
        }
        if (nyBone >= headY && nyBone <= 0.35) {
          const tSh = (nyBone - headY) / (0.35 - headY);
          const shaftX = headX + 0.06 * tSh;
          const shaftHalfW = 0.056 * (1 - 0.10 * tSh);
          const dShaft = Math.abs(nxBone - shaftX);
          if (dShaft < shaftHalfW + edgeSharp) {
            const sMask = clamp(0.5 - (dShaft - shaftHalfW) / edgeSharp, 0, 1);
            const sNorm = dShaft / shaftHalfW;
            const shaftBone = sNorm > 0.54 ? 0.93 : 0.66;
            inBone = Math.max(inBone, shaftBone * sMask);
            lungAirFrac *= (1 - 0.74 * sMask);
          }
        }
      }
    }

    return { inSoft, softThickness, mediastinumDensity, vascularDensity, inBone, fracRadiolucency, lungAirFrac };
  }

  function createPhysicsRuntime(opts) {
    const state = opts.state;
    const engine3d = opts.engine3d || {};
    const $ = (id) => document.getElementById(id);

    // Canvas do receptor digital DR 2D (acoplado como textura da tela no 3D quando disponível)
    const imgCanvas = document.createElement('canvas');
    imgCanvas.width = imgCanvas.height = IMG;
    const imgCtx = imgCanvas.getContext('2d');

    let spectrum = computeSpectrum(state.kvp);
    let rawSpectrum = computeRawSpectrum(state.kvp);
    const cdf = new Float32Array(151);

    function buildSampler() {
      let acc = 0;
      for (let E = 0; E <= 150; E++) { acc += rawSpectrum[E]; cdf[E] = acc; }
      if (acc <= 0) return;
      for (let E = 0; E <= 150; E++) cdf[E] /= acc;
    }

    function updateSpectrum() {
      spectrum = computeSpectrum(state.kvp);
      rawSpectrum = computeRawSpectrum(state.kvp);
      buildSampler();
    }

    function sampleEnergy() {
      const r = Math.random();
      for (let E = 6; E <= 150; E++) {
        if (cdf[E] >= r) return (E === 59 || E === 67) && Math.random() < 0.7 ? E : E - Math.random();
      }
      return state.kvp - 1;
    }

    function meanEnergy() {
      let a = 0, b = 0;
      for (let E = 1; E <= 150; E++) { a += E * spectrum[E]; b += spectrum[E]; }
      return b > 0 ? a / b : state.kvp * 0.45;
    }

    buildSampler();

    const setText = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    const setHtml = (id, v) => { const el = $(id); if (el) el.innerHTML = v; };
    const setWidth = (id, v) => { const el = $(id); if (el) el.style.width = v; };

    const prevCanvas = $('previewCanvas');
    const pctx = prevCanvas ? prevCanvas.getContext('2d') : null;
    const pipCanvas = $('mobilePipCanvas');
    const pipCtx = pipCanvas ? pipCanvas.getContext('2d') : null;
    const PW = prevCanvas ? prevCanvas.width : IMG;
    const PH = prevCanvas ? prevCanvas.height : IMG;
    const prevImg = pctx ? pctx.createImageData(PW, PH) : null;
    const rawBriBuf = new Float32Array(PW * PH);
    const tmpBriBuf = new Float32Array(PW * PH);
    const sharpBlurBuf = new Float32Array(PW * PH);
    const noiseField = new Float32Array(PW * PH);
    for (let i = 0; i < PW * PH; i++) noiseField[i] = gauss();


  /**
   * Calcula matematicamente a projeção real onde o cone de raios X e o Raio Central (RC) interceptam
   * o Tórax (PA ou Perfil Esquerdo) e o detector ativo, aplicando Gaussian Blur de penumbra geométrica,
   * borramento cinético cardíaco por tempo de exposição (ms), contraste kVp, fog de Grade, ruído quântico (mAs)
   * e colimação retangular em tempo real.
   */
  function updatePreviewRadiograph() {
    const { kvp, mas, grid, focus, sid, tubeAngle, tubePos, receptor, region, buckyPos } = state;
    const pathology = normalizePathology(state.pathology);
    const scen = state.clinicalScenario || 'standard';
    const isExpErr = (scen === 'err_exp' || scen === 'err_expiration');
    const isSupine = (receptor === 'table' || (region !== 'thorax_lat' && scen === 'err_supine'));
    const isLatRotErr = (region === 'thorax_lat' && !isSupine && (scen === 'err_supine' || scen === 'err_lat_rot'));
    const isPoorInsp = (isExpErr || isSupine);
    const isScapOver = (scen === 'err_scap' || scen === 'err_arms');
    const colX = state.colX || 35, colZ = state.colZ || 43;
    const colFracX = clamp(colX / 43, 8 / 43, 1.0);
    const colFracZ = clamp(colZ / 43, 8 / 43, 1.0);
    // Fator de área irradiada: quanto menor a área colimada, menor o espalhamento Compton e melhor o contraste
    const areaFrac = (colX * colZ) / (43 * 43);
    const colScatterFactor = 0.22 + 0.78 * areaFrac;
    const colContrastBoost = 1.0 + 0.18 * (1 - areaFrac);

    const regDef = REGION_DEFS[region] || REGION_DEFS.thorax_pa;
    const kvNorm = (kvp - 40) / 85;             // 0 (40 kVp) → 1 (125 kVp)
    if (!prevCanvas || !pctx || !prevImg) return;
      const d = prevImg.data;

    // Lei do Inverso do Quadrado da Distância: I ∝ (100 / DFoFi)²
    const invSqFactor = Math.pow(100 / sid, 2);

    // Magnificação Geométrica: M = DFoFi / (DFoFi - DOFi)
    // Em PA ortostático, DOFi cardíaca ~ 4 cm; em Perfil Esquerdo ~ 6 cm; em AP deitado na Mesa ou Perfil Direito (Erro 2) ~ 14 cm!
    const dofiCm = isSupine ? 16 : (region === 'thorax_lat' ? 20 : 12);
    const dofiHeartCm = isSupine ? 14 : (region === 'thorax_lat' ? (isLatRotErr ? 14 : 6) : 4);
    const sodCm = Math.max(20, sid - dofiCm);
    const magFactor = sid / sodCm;                      // ~1,19× em 100 cm → ~1,07× em 180 cm
    const magRef = 180 / (180 - 12);                    // referência padrão Tórax PA 180 cm
    const relScale = magFactor / magRef;                // DFoFi curta (100 cm) amplia visivelmente a caixa torácica e silhueta cardíaca!

    // Ângulo de incidência do feixe em relação à normal do receptor ativo (0° na Mesa ou 90° no Bucky Mural)
    const refAngle = receptor === 'wall' ? 90 : 0;
    const deltaDeg = clamp(tubeAngle - refAngle, -75, 75);
    const deltaRad = degToRad(deltaDeg);
    const sinAng = Math.sin(deltaRad);
    const cosObl = Math.max(0.32, Math.cos(deltaRad));

    // Cálculo matemático exato da interceptação craniocaudal do Raio Central (RC) em relação ao Bucky / Tórax (T7):
    const beamTanOffsetCm = sid * Math.tan(deltaRad);
    const rcOffsetCm = (tubePos - buckyPos) + beamTanOffsetCm;
    const DET_HALF_CM = DET_HALF * SCENE_CM_PER_UNIT;   // 22 cm (receptor 44×44 cm)
    const projShiftNorm = rcOffsetCm / DET_HALF_CM;     // deslocamento longitudinal normalizado do RC no detector [-1, +1]

    const activeProjRegion = (!isSupine && region === 'thorax_lat') ? 'thorax_lat' : 'thorax_pa';
    const effShiftNorm = projShiftNorm;

    // Distorção de alongamento (elongation) proporcional ao ângulo de incidência
    const elongation = (1 / cosObl) * (1 + 0.25 * Math.abs(Math.tan(deltaRad)));

    // Penumbra geométrica nas bordas: Foco Fino (0,6 mm) vs. Foco Grosso (1,2 mm)
    const sodRatio = dofiCm / sodCm;
    const edgeSharp = (focus === 'fine' ? 0.009 : 0.028) * (0.75 + 1.5 * sodRatio) * Math.sqrt(elongation);
    const blurSigmaPx = focus === 'fine'
      ? Math.max(0, (sodRatio - 0.14) * 2.2)
      : (0.78 + sodRatio * 4.0);

    // Contraste dependente do kVp e do fechamento da Colimação
    const boneContrast = clamp((0.92 - 0.56 * Math.pow(kvNorm, 0.85)) * colContrastBoost, 0.18, 0.98);

    // Corrente (mA) e Tempo de Exposição (ms / s) reais: t = mAs / mA
    const curMa = getMa(state);
    const expTimeSec = mas / curMa;
    const expTimeMs = expTimeSec * 1000;

    // Calibração clínica para Tórax PA (115 kVp, 4 mAs, 180 cm -> EI ~ 390, DI ~ -0.1) e Tórax Perfil (125 kVp, 8 mAs, 180 cm -> EI ~ 400, DI ~ 0.0)
    const regSensMap = { thorax_pa: 3.15, thorax_lat: 1.37 };
    const regSens = regSensMap[activeProjRegion] || 3.15;

    // Densidade / Exposição FÍSICA real (usada para EI e DI pela Lei 1/d²)
    const exposureFactor = (mas / 12) * regSens * invSqFactor * cosObl * (0.48 + 1.25 * Math.pow(kvp / 72, 2.25)) * (grid ? 0.82 : (1.05 + 0.30 * colScatterFactor));

    // Compensação parcial de janela digital DR (auto-windowing) para DFoFi curta (ex: 100 cm na Mesa):
    // mantém EI e DI acusando a superexposição física pela Lei 1/d², mas preserva ~78% da legibilidade anatômica no canvas
    // para evidenciar a elevação diafragmática visceral e a cardiomegalia falsa, escurecendo se o usuário elevar o mAs.
    const refInvSq180 = Math.pow(100 / 180, 2); // ~0,3086
    const visualInvSq = invSqFactor > refInvSq180
      ? refInvSq180 * (1.0 + 0.22 * ((invSqFactor - refInvSq180) / (1.0 - refInvSq180)))
      : invSqFactor;
    const visualExposureFactor = exposureFactor * (visualInvSq / invSqFactor);

    // Névoa cinza (fog) de radiação espalhada proporcional à área colimada (areaFrac) e ao estado da Grade Antidifusora
    const scatterFog = (grid ? 0.038 * kvNorm : (0.28 + 0.34 * kvNorm)) * colScatterFactor;

    // Granulação (ruído quântico / quantum mottle) inversamente proporcional aos fótons efetivos que chegam ao detector
    const effMas = Math.max(0.4, mas * regSens * invSqFactor * cosObl * Math.pow(kvp / 65, 1.4));
    const noiseAmp = effMas < 12
      ? 44 * Math.pow(1 / Math.max(0.55, effMas), 0.62)
      : 7.5 / Math.sqrt(effMas / 10);

    // Em Tórax, tempo longo (> 25 ms no PA ou > 30 ms no Perfil) adiciona borramento cinético cardíaco/vascular e DFoFi curta (< 180 cm) amplia o coração
    const motionBlurThreshMs = activeProjRegion === 'thorax_lat' ? 30 : 25;
    const excessMs = Math.max(0, expTimeMs - motionBlurThreshMs);
    const thoraxMotionBlurPx = excessMs > 0 ? clamp(0.55 + excessMs / 24, 0, 3.2) : 0;
    const totalBlurSigmaPx = blurSigmaPx + thoraxMotionBlurPx * 0.85;

    // Passo 1: Calcula a projeção radiográfica real conforme a região anatômica atingida pelo feixe
    for (let y = 0; y < PH; y++) {
      const nyRaw = (y / (PH - 1)) * 2 - 1;    // -1 (topo/crânio) a +1 (base/diafragma)
      // O deslocamento longitudinal do tubo ou ângulo sem Trava RC desloca o tórax verticalmente no detector
      const nyShifted = nyRaw - effShiftNorm * 0.65;
      const nySoft = nyShifted / (relScale * (1 + 0.32 * (elongation - 1)));
      const nyBone = nyShifted / (relScale * (1 + 0.55 * (elongation - 1)));
      for (let x = 0; x < PW; x++) {
        const nxRaw = (x / (PW - 1)) * 2 - 1;  // -1 (direita do paciente) a +1 (esquerda do paciente)
        const nxPhantom = nxRaw / relScale;
        const nxBone = nxPhantom / (1 + 0.18 * (elongation - 1));
        const idx = y * PW + x;

        // Efeito anódico sutil ao longo do eixo longitudinal do tubo
        const heelFactor = 1 - 0.14 * ((nyRaw + 1) * 0.5);

        let inSoft = 0, softThickness = 0, mediastinumDensity = 0, vascularDensity = 0;
        let inBone = 0, fracRadiolucency = 0, lungAirFrac = 0;

        if (activeProjRegion === 'thorax_lat') {
          const latPx = computeThoraxLatPixel(nxPhantom, nySoft, nxBone, nyBone, cosObl, edgeSharp, isPoorInsp, isExpErr, isLatRotErr, isScapOver, pathology, thoraxMotionBlurPx);
          inSoft = latPx.inSoft;
          softThickness = latPx.softThickness;
          mediastinumDensity = latPx.mediastinumDensity;
          vascularDensity = latPx.vascularDensity;
          inBone = latPx.inBone;
          fracRadiolucency = latPx.fracRadiolucency;
          lungAirFrac = latPx.lungAirFrac;
        } else {
          // TÓRAX PA EM PÉ ANATOMICAMENTE FIEL (BONTRAGER CAP. 2):
          // Contorno de pescoço/ombros/parede torácica lateral, campos pulmonares aerados radiolucentes,
          // hemicúpulas diafragmáticas arqueadas com seios costofrênicos laterais profundos em "V" agudo,
          // fígado subdiafragmático e bolha gástrica esquerda, silhueta cardiomediastinal, botão aórtico,
          // traqueia + carina + brônquios fontes, hilos e trama broncovascular dicotômica,
          // arcos costais posteriores e anteriores cruzados, clavículas em "S", escápulas (normais ou sobrepostas) e coluna torácica.
          const ax = Math.abs(nxBone);
          const axPh = Math.abs(nxPhantom);
          const isPaRotErr = isExpErr && !isSupine;
          const rotHemiShift = isPaRotErr ? (nxBone < 0 ? -0.042 : 0.042) : 0;
          const rotMedShift = isPaRotErr ? 0.032 : 0;

          // 1. Contorno Anatômico Externo (Pescoço, Ombros/Trapézio e Parede Torácica Lateral; ar livre externo = preto)
          let bodyHalfW = 0.78;
          if (nySoft < -0.66) {
            bodyHalfW = 0.22 + 0.08 * clamp((nySoft + 0.92) / 0.26, 0, 1); // Pescoço cervical
          } else if (nySoft < -0.44) {
            const tSh = (nySoft + 0.66) / 0.22; // Rampa dos trapézios e ombros
            bodyHalfW = 0.30 + 0.54 * Math.sin(tSh * Math.PI * 0.5);
          } else {
            // Tórax lateral afilando suavemente da cintura escapular até o hipocôndrio
            bodyHalfW = 0.82 - 0.09 * clamp((nySoft + 0.44) / 1.32, 0, 1);
          }
          bodyHalfW += rotHemiShift * (nySoft >= -0.48 ? 0.75 : 0.25);
          const softDist = Math.max(axPh - bodyHalfW, Math.abs(nySoft) - 0.92);
          inSoft = clamp(0.5 - softDist / edgeSharp, 0, 1);
          // Espessura da parede muscular torácica (mais visível nas bordas laterais ao redor da caixa torácica)
          const wallRimBoost = (ax > 0.56 && ax < bodyHalfW && nySoft > -0.48) ? 0.32 * Math.exp(-Math.pow((ax - 0.66) / 0.08, 2)) : 0;
          softThickness = inSoft * (0.72 * Math.sqrt(clamp(1 - Math.pow(axPh / (bodyHalfW + 0.04), 2), 0.15, 1)) + wallRimBoost) / cosObl;

          // 2. Hemicúpulas Diafragmáticas (Direita em nxBone < 0 ligeiramente mais alta que a Esquerda em nxBone > 0)
          //    Pico da cúpula em nxBone = ±0.30; nas bordas laterais (ax de 0.30 a 0.63) desce acentuadamente até nyBone ~ +0.58,
          //    formando seios costofrênicos laterais em "V" profundo, estreito, agudo e bem aerado.
          //    Em Erro 1 (Sem 2ª Inspiração) ou Erro 2 (Deitado), o diafragma sobe para nyBone ~ +0.16 / +0.20 (7–8 costelas).
          const domePeakY = isPoorInsp ? (nxBone < 0 ? 0.16 : 0.20) : (nxBone < 0 ? 0.34 : 0.39);
          const domeCenterX = nxBone < 0 ? -0.30 : 0.30;
          const latDist = Math.abs(nxBone - domeCenterX);
          const domeDrop = ax > 0.30
            ? (isPoorInsp ? 0.26 : 0.23) * Math.pow((ax - 0.30) / 0.33, 1.62)
            : 0.88 * Math.pow(latDist, 2);
          const domeY = domePeakY + domeDrop;

          // 3. Campos Pulmonares Direito e Esquerdo (dos ápices acima das clavículas até as cúpulas diafragmáticas e seios costofrênicos)
          const lungTopY = -0.62 + 1.45 * Math.pow(Math.max(0, ax - 0.16), 2);
          const lungLatMax = (0.63 + rotHemiShift) - 0.24 * Math.pow(clamp((-0.08 - nyBone) / 0.56, 0, 1), 1.6);
          const lungMedMin = 0.055 + 0.025 * clamp((-0.25 - nyBone) / 0.38, 0, 1);

          if (nyBone > lungTopY && nyBone < domeY && ax > lungMedMin && ax < lungLatMax) {
            const dTopL = nyBone - lungTopY;
            const dBotL = domeY - nyBone; // desce até o ângulo agudo do seio costofrênico lateral
            const dLatL = lungLatMax - ax;
            const dMedL = ax - lungMedMin;
            const inLateralSulcus = ax > 0.38 && nyBone > domePeakY;
            const lungEdgeDist = Math.min(dTopL, dBotL * (inLateralSulcus ? 1.15 : 0.82), dLatL, dMedL);
            const featherW = inLateralSulcus ? 0.018 : 0.048;
            const lungEnv = clamp(lungEdgeDist / featherW, 0, 1);
            // Parênquima pulmonar aerado (ou hipoventilado/opaco nas bases quando falta 2ª inspiração ou em decúbito)
            const apicoBasalGrad = 0.92 + 0.08 * clamp((nyBone + 0.5) / 0.9, 0, 1);
            let inspAeration = 1.0;
            if (isPoorInsp) {
              const basalCrowd = clamp((nyBone - (domeY - 0.22)) / 0.22, 0, 1);
              inspAeration = 0.82 - 0.34 * basalCrowd;
            }
            lungAirFrac = clamp(0.88 * lungEnv * apicoBasalGrad * inspAeration, 0, 0.94);
            // Realça levemente a aeração radiolucente bem no recesso em "V" do seio costofrênico lateral no padrão ouro
            if (!isPoorInsp && inLateralSulcus && dBotL > 0.008 && dLatL > 0.008) {
              lungAirFrac = Math.max(lungAirFrac, 0.78 * lungEnv);
            }
          }

          // Pneumonia Alveolar no Lobo Inferior Direito (PA, nxBone < 0): consolidação basal algodonosa + broncogramas aéreos + apagamento da cúpula
          let pneuBaseRight = 0;
          if (pathology === 'pneumonia' && nxBone < -0.11 && ax < lungLatMax + 0.01 && nyBone > -0.06 && nyBone < domeY + 0.045 && inSoft > 0.1) {
            const lowCloud = 0.14 * Math.sin(nxBone * 14 + nyBone * 11 + 0.4) * Math.cos(nxBone * 9 - nyBone * 13);
            const floc = lowCloud + 0.10 * Math.sin(nxBone * 26 + nyBone * 19) + 0.07 * Math.cos(nxBone * 41 - nyBone * 33) + 0.045 * Math.sin(nxBone * 63 + nyBone * 57);
            const dxPn = (nxBone - (-0.34)) / 0.21;
            const dyPn = (nyBone - (domePeakY - 0.08)) / 0.165;
            const pnRad = Math.hypot(dxPn, dyPn) - floc;
            const latEdgeM = clamp((lungLatMax + 0.01 - ax) / 0.048, 0, 1);
            const medEdgeM = clamp((-0.145 - nxBone) / 0.068, 0, 1);
            const botEdgeM = clamp((domeY + 0.040 - nyBone) / 0.038, 0, 1);
            const alveolarTex = 0.72 + 0.28 * (0.5 + 0.5 * Math.sin(nxBone * 38 + 0.7) * Math.cos(nyBone * 34)) + 0.14 * Math.sin(nxBone * 62 - nyBone * 54);
            let pnDens = clamp((1.10 - pnRad) / 0.60, 0, 1) * latEdgeM * medEdgeM * botEdgeM * clamp(alveolarTex, 0.55, 1.08);
            pneuBaseRight = pnDens;
            if (pnDens > 0.09) {
              const dBr = Math.min(
                distToSeg(nxBone, nyBone, -0.17, domePeakY - 0.31, -0.30, domePeakY - 0.11),
                distToSeg(nxBone, nyBone, -0.26, domePeakY - 0.16, -0.40, domePeakY - 0.03),
                distToSeg(nxBone, nyBone, -0.24, domePeakY - 0.17, -0.21, domePeakY - 0.02),
                distToSeg(nxBone, nyBone, -0.20, domePeakY - 0.24, -0.45, domePeakY - 0.09)
              );
              const brAir = clamp(1 - dBr / 0.0115, 0, 1) * clamp((pnDens - 0.14) / 0.32, 0, 1);
              pnDens *= (1 - 0.90 * brAir);
              lungAirFrac = Math.max(lungAirFrac * (1 - 0.80 * pnDens), 0.86 * brAir);
              mediastinumDensity = Math.max(mediastinumDensity, 0.82 * pnDens);
            }
          }

          // 4. Abdome Superior Subdiafragmático (Fígado radiopaco à direita, Hemicúpula Esquerda + Bolha Gástrica radiolucente)
          if (nyBone >= domeY - 0.015 && inSoft > 0.05 && ax < 0.68) {
            const effDiaEdge = (nxBone < 0 && pneuBaseRight > 0.18) ? edgeSharp * (1.15 + 3.4 * pneuBaseRight) : edgeSharp * 1.15;
            const subDiaphMask = clamp((nyBone - (domeY - 0.010)) / effDiaEdge, 0, 1);
            // Contorno nítido da cúpula diafragmática + opacidade hepática/subfrênica (apagamento pelo Sinal da Silhueta na Pneumonia LID)
            const domeSharpScale = nxBone < 0 ? clamp(1 - pneuBaseRight * 2.2, 0, 1) : 1;
            const domeCrestBoost = (Math.abs(nyBone - domeY) < 0.018 ? 0.14 : 0) * domeSharpScale;
            let subDensity = (0.83 + domeCrestBoost) * subDiaphMask;

            // Bolha Gástrica (ar no fundo do estômago sob a hemicúpula diafragmática esquerda: nxBone > 0)
            const gBubbleCenterY = domePeakY + 0.115;
            if (nxBone > 0.12 && nyBone > domeY + 0.022) {
              const gBubbleR = Math.hypot((nxBone - 0.31) / 0.115, (nyBone - gBubbleCenterY) / 0.058);
              if (gBubbleR < 1.08) {
                if (gBubbleR < 0.92 && nyBone < gBubbleCenterY + 0.040) {
                  const gbAir = (1 - Math.pow(gBubbleR / 0.92, 2));
                  subDensity *= (1 - 0.78 * gbAir);
                  lungAirFrac = Math.max(lungAirFrac, gbAir * 0.62);
                } else {
                  subDensity += 0.08; // parede gástrica / nível hidroaéreo
                }
              }
            }
            mediastinumDensity = Math.max(mediastinumDensity, subDensity);
          }

          // 5. Silhueta Cardiomediastinal, Pedículo Vascular, Botão Aórtico e Tronco Pulmonar (mediastinumDensity)
          //    DOFi cardíaca muda fisicamente de ~4 cm (PA ortostático) para ~14 cm (AP deitado na Mesa);
          //    DFoFi curta (< 180 cm) e incidência AP ampliam geometricamente o coração (cardiomegalia falsa),
          //    enquanto falta de 2ª inspiração horizontaliza o diafragma e alarga transversalmente o coração.
          const magHeartActual = sid / Math.max(20, sid - dofiHeartCm);
          const magHeartRef = 180 / (180 - 4);
          const heartGeomMag = magHeartActual / magHeartRef;
          const sidShortBoost = 0.22 * clamp((180 - sid) / 80, 0, 1);
          const apDivergenceBoost = isSupine ? 0.16 : 0.0;
          const expTransverseBoost = (isExpErr && !isSupine) ? 0.15 : 0.0;
          const cardiomegalyScale = heartGeomMag * (1.0 + sidShortBoost + apDivergenceBoost + expTransverseBoost);
          const heartEdgeBlur = 1.0 + 0.35 * clamp((expTimeMs - 25) / 80, 0, 1);

          // Pedículo vascular / Mediastino superior e médio (alarga em decúbito dorsal por engurgitamento venoso; desloca levemente na rotação PA)
          const supineMedExtra = isSupine ? 0.042 * clamp((-0.05 - nyBone) / 0.45, 0, 1) : 0;
          if (nyBone > -0.70 && nyBone < 0.42) {
            const medRightEdge = -0.095 + rotMedShift - supineMedExtra - 0.020 * Math.exp(-Math.pow((nyBone + 0.10) / 0.18, 2));
            const medLeftEdge = 0.090 + rotMedShift + supineMedExtra + 0.025 * clamp((-0.15 - nyBone) / 0.40, 0, 1);
            if (nxBone >= medRightEdge && nxBone <= medLeftEdge) {
              const mDist = Math.min(nxBone - medRightEdge, medLeftEdge - nxBone);
              const mMask = clamp(mDist / (edgeSharp * 1.5), 0, 1);
              mediastinumDensity = Math.max(mediastinumDensity, 0.62 * mMask);
              lungAirFrac *= (1 - 0.85 * mMask);
            }
          }

          // Botão Aórtico (proeminência arredondada superior esquerda em nxBone ~ +0.115, nyBone ~ -0.22)
          const knobR = Math.hypot((nxBone - (0.110 + supineMedExtra * 0.6)) / 0.085, (nyBone + 0.215) / 0.072);
          if (knobR < 1.0 && nxBone > 0) {
            const knobVal = Math.pow(1 - knobR * knobR, 0.62);
            mediastinumDensity = Math.max(mediastinumDensity, 0.68 * knobVal);
            lungAirFrac *= (1 - 0.88 * knobVal);
          }

          // Arco Médio Esquerdo (Tronco da Artéria Pulmonar em nxBone ~ +0.125, nyBone ~ -0.06)
          const paTrunkR = Math.hypot((nxBone - 0.115) / 0.078, (nyBone + 0.055) / 0.075);
          if (paTrunkR < 1.0 && nxBone > 0) {
            const paVal = Math.pow(1 - paTrunkR * paTrunkR, 0.65);
            mediastinumDensity = Math.max(mediastinumDensity, 0.64 * paVal);
            lungAirFrac *= (1 - 0.84 * paVal);
          }

          // Coração Assimetricamente Projetado: Átrio Direito e Ventrículo Esquerdo (sobe levemente com cúpula elevada)
          const heartShiftY = isPoorInsp ? -0.10 : 0.0;
          if (nyBone > -0.08 + heartShiftY && nyBone < 0.44 + heartShiftY * 0.5) {
            const hT = clamp((nyBone - heartShiftY + 0.04) / 0.44, 0, 1);
            const rightHeartX = -(0.08 + 0.085 * Math.sin(hT * Math.PI * 0.92)) * cardiomegalyScale + rotMedShift;
            const leftHeartX = (0.11 + 0.255 * Math.sin(Math.pow(hT, 0.78) * Math.PI * 0.86)) * cardiomegalyScale + rotMedShift;
            const hCenter = 0.5 * (rightHeartX + leftHeartX);
            const hHalfW = Math.max(0.05, 0.5 * (leftHeartX - rightHeartX)) * heartEdgeBlur;
            const hNormX = (nxBone - hCenter) / hHalfW;
            const hNormY = (nyBone - (0.19 + heartShiftY * 0.7)) / (0.22 * heartEdgeBlur);
            const heartEll = Math.hypot(hNormX, hNormY * (nxBone > hCenter ? 0.92 : 1.08));
            if (heartEll < 1.04) {
              const hSharpExp = expTimeMs > 28 ? 1.05 : 0.58;
              const hProfile = Math.pow(clamp(1 - heartEll * heartEll, 0, 1), hSharpExp);
              const heartDens = 0.56 + 0.24 * hProfile;
              mediastinumDensity = Math.max(mediastinumDensity, heartDens * clamp((1.04 - heartEll) / (edgeSharp * 2.8), 0, 1));
              lungAirFrac *= (1 - 0.88 * clamp(hProfile * 1.15, 0, 1));
            }
          }

          // 6. Traqueia Radiolucente, Carina (nyBone ~ -0.12) e Brônquios Principais Direito e Esquerdo
          //    Em expiração (isExpErr), permanece radiolucente, apenas um pouco mais estreita e com contraste aéreo suavemente reduzido
          let airwayLucency = 0;
          const trBotY = isExpErr ? -0.14 : -0.12;
          const brBotY = isExpErr ? 0.00 : 0.03;
          const trHalfW = isExpErr ? 0.019 : 0.024;
          if (nyBone >= -0.82 && nyBone <= trBotY) {
            const trCenterX = nyBone > -0.28 ? -0.010 * ((nyBone + 0.28) / 0.16) : -0.004;
            const dTr = Math.abs(nxBone - trCenterX);
            if (dTr < trHalfW) {
              const trRing = 0.88 + 0.12 * Math.cos(nyBone * 110);
              airwayLucency = Math.sqrt(1 - Math.pow(dTr / trHalfW, 2)) * trRing;
            }
          } else if (nyBone > trBotY && nyBone <= brBotY) {
            const bSpan = Math.max(0.06, brBotY - trBotY);
            const bProg = (nyBone - trBotY) / bSpan;
            const rBronchX = -0.010 - 0.135 * bProg;
            const lBronchX = -0.006 + 0.165 * Math.pow(bProg, 0.82);
            const dRB = Math.abs(nxBone - rBronchX);
            const dLB = Math.abs(nxBone - lBronchX);
            const bHalfW = (isExpErr ? 0.014 : 0.018) * (1 - 0.25 * bProg);
            if (dRB < bHalfW) airwayLucency = Math.max(airwayLucency, Math.sqrt(1 - Math.pow(dRB / bHalfW, 2)) * 0.85);
            if (dLB < bHalfW) airwayLucency = Math.max(airwayLucency, Math.sqrt(1 - Math.pow(dLB / bHalfW, 2)) * 0.85);
          }
          if (isExpErr) {
            airwayLucency *= 0.06;
          }
          if (airwayLucency > 0) {
            mediastinumDensity *= (1 - (isExpErr ? 0.12 : 0.58) * airwayLucency);
            if (!isExpErr) {
              lungAirFrac = Math.max(lungAirFrac, airwayLucency * 0.52);
              fracRadiolucency = Math.max(fracRadiolucency, airwayLucency * 0.34);
            }
          }

          // 7. Hilos Pulmonares e Trama Broncovascular Dicotômica (com congestão basal em Expiração e cefalização apical em Decúbito)
          const hilarX = nxBone < 0 ? -0.155 : 0.165;
          const hilarY = nxBone < 0 ? 0.015 : -0.035;
          const dxHil = nxBone - hilarX;
          const dyHil = nyBone - hilarY;
          const rHil = Math.hypot(dxHil, dyHil * 0.82);
          if (rHil < 0.11 && ax > 0.09) {
            const hilLob = 0.75 + 0.25 * Math.cos(Math.atan2(dyHil, dxHil) * 4);
            const hilDens = Math.pow(1 - rHil / 0.11, 1.3) * (isSupine ? 0.52 : 0.42) * hilLob;
            mediastinumDensity = Math.max(mediastinumDensity, hilDens);
          }
          if (lungAirFrac > 0.10 && rHil > 0.03 && rHil < 0.48) {
            const vAng = Math.atan2(dyHil, Math.abs(dxHil) + 0.02);
            const b1 = Math.max(0, Math.cos(vAng * 7.0 + rHil * 8.5));
            const b2 = Math.max(0, Math.cos(vAng * 15.0 - rHil * 14.0 + Math.sin(vAng * 5.0) * 1.4));
            const b3 = Math.max(0, Math.sin(vAng * 28.0 + rHil * 22.0));
            const treePattern = 0.52 * Math.pow(b1, 3.2) + 0.34 * Math.pow(b2, 4.0) + 0.14 * Math.pow(b3, 4.5);
            const radialTaper = Math.exp(-rHil * (isPoorInsp ? 3.4 : 4.2)) * clamp((0.46 - rHil) / 0.14, 0, 1);
            // Em decúbito dorsal (receptor === 'table'), há ingurgitamento dos vasos nos lobos superiores (cefalização)
            const baseGravity = isSupine
              ? (1.28 + 0.42 * clamp(-dyHil / 0.30, -0.3, 1.0))
              : (1.0 + 0.35 * clamp(dyHil / 0.30, -0.3, 1.0)) * (isPoorInsp ? 1.48 : 1.0);
            const vesselSharp = clamp(1 - thoraxMotionBlurPx * 0.28, 0.35, 1);
            vascularDensity = treePattern * radialTaper * baseGravity * vesselSharp * Math.max(0.42, lungAirFrac) * 0.58;
          }

          // 8. Esqueleto Torácico: Coluna Torácica (T1–T12), Clavículas em "S", Escápulas e Arcos Costais
          const lowKvpBoneBoost = 1.0 + 0.95 * Math.pow(clamp((98 - kvp) / 48, 0, 1), 1.25);

          // Coluna Torácica (T1–T12)
          if (ax < 0.088 && Math.abs(nyBone) < 0.86) {
            const vCycle = (nyBone + 0.82) * 38.0;
            const vBody = Math.cos(vCycle);
            const xNormV = ax / 0.088;
            let spineDens = (0.58 + 0.18 * clamp(vBody, -0.4, 1)) * (1 - 0.35 * xNormV * xNormV);
            if (vBody > 0.78) spineDens += 0.14;
            if (ax < 0.018 && Math.sin(vCycle) > 0.35) spineDens += 0.16;
            if (Math.abs(ax - 0.056) < 0.015 && vBody > 0.15) spineDens += 0.14;
            inBone = Math.max(inBone, spineDens * 0.72 * (0.85 + 0.15 * lowKvpBoneBoost));
          }

          // Clavículas Superiores em "S" (angulação cefálica projeta clavículas superiormente;
          // em Erro 1 no PA, rotação axial produz assimetria marcante das extremidades mediais/articulações esternoclaviculares
          // em relação aos processos espinhosos + leve desnível de altura entre direita e esquerda)
          const clavTiltShift = -0.32 * sinAng;
          const clavMedStart = isPaRotErr ? (nxBone < 0 ? 0.014 : 0.118) : 0.052;
          const clavLatEnd = isPaRotErr ? (nxBone < 0 ? 0.63 : 0.71) : 0.68;
          const clavRotYOff = isPaRotErr ? (nxBone < 0 ? 0.024 : -0.022) : 0.0;
          if (nyBone > -0.88 && nyBone < -0.18 && ax >= clavMedStart && ax <= clavLatEnd) {
            const tClav = (ax - clavMedStart) / Math.max(0.15, clavLatEnd - clavMedStart);
            const clavY = -0.455 - 0.135 * tClav + 0.022 * Math.sin(tClav * Math.PI * 2.0) + clavTiltShift + clavRotYOff;
            const medHeadBoost = tClav < 0.09 ? (1.0 + 0.22 * (1 - tClav / 0.09)) : 1.0;
            const clavHalfW = 0.024 * (1.15 - 0.30 * tClav) * medHeadBoost;
            const dClav = Math.abs(nyBone - clavY);
            if (dClav < clavHalfW + edgeSharp) {
              const cMask = clamp(0.5 - (dClav - clavHalfW) / edgeSharp, 0, 1);
              const cEdge = dClav / clavHalfW;
              const clavCort = cEdge > 0.62 ? 0.76 : 0.54;
              inBone = Math.max(inBone, clavCort * cMask * lowKvpBoneBoost * (isPaRotErr && tClav < 0.12 ? 0.90 : 0.82));
            }
          }

          // Escápulas: fora dos campos pulmonares no Padrão Ouro (borda medial em ax ~ 0.50);
          // sobrepostas dentro dos pulmões no Erro 3 (Braços Soltos -> borda medial em ax ~ 0.28..0.34!)
          if (isScapOver) {
            if (ax >= 0.25 && ax <= 0.62 && nyBone >= -0.48 && nyBone <= 0.09) {
              const tSc = clamp((nyBone + 0.45) / 0.53, 0, 1);
              // Borda vertebral (medial) oblíqua invadindo o terço médio/superior do pulmão até o ângulo inferior
              const scapMedBorder = 0.28 + 0.06 * Math.sin(tSc * Math.PI * 0.55) + 0.04 * Math.pow(tSc, 2.2);
              const scapLatBorder = 0.56 - 0.14 * Math.pow(tSc, 1.45);
              const dScapMed = Math.abs(ax - scapMedBorder);
              const dScapLat = Math.abs(ax - scapLatBorder);
              if (dScapMed < 0.018 && nyBone > -0.45 && nyBone < 0.08) {
                inBone = Math.max(inBone, 0.66 * Math.exp(-Math.pow(dScapMed / 0.011, 2)) * lowKvpBoneBoost);
              } else if (dScapLat < 0.016 && nyBone > -0.42 && nyBone < 0.08) {
                inBone = Math.max(inBone, 0.52 * Math.exp(-Math.pow(dScapLat / 0.010, 2)) * lowKvpBoneBoost);
              } else if (ax > scapMedBorder && ax < scapLatBorder && nyBone > -0.44 && nyBone < 0.07) {
                // Lâmina da escápula + espinha escapular oblíqua projetada sobre o pulmão
                const dSpine = Math.abs(nyBone - (-0.42 + 0.16 * clamp((ax - 0.28) / 0.26, 0, 1)));
                const spineBoost = dSpine < 0.022 ? 0.26 * (1 - dSpine / 0.022) : 0;
                inBone = Math.max(inBone, (0.30 + spineBoost) * lowKvpBoneBoost);
              }
            }
            // Queixo Abaixo / Mento em "U" (Bontrager): projeta-se sobre os ápices pulmonares mediais e traqueia superior
            if (ax < 0.22 && nyBone < -0.42) {
              const yMandU = -0.465 - 0.42 * Math.pow(ax / 0.215, 2.15);
              if (nyBone <= yMandU + 0.036) {
                const chinInterior = clamp((yMandU + 0.018 - nyBone) / 0.06, 0, 1);
                const dMandBorder = Math.abs(nyBone - yMandU);
                const mandMask = clamp(0.5 - (dMandBorder - 0.022) / edgeSharp, 0, 1);
                if (mandMask > 0) {
                  const mandBone = (dMandBorder > 0.010 ? 0.90 : 0.72) * mandMask;
                  inBone = Math.max(inBone, mandBone * lowKvpBoneBoost);
                }
                const dTeeth = Math.abs(nyBone - (yMandU - 0.055));
                if (ax < 0.135 && dTeeth < 0.022) {
                  inBone = Math.max(inBone, 0.82 * clamp((0.022 - dTeeth) / 0.012, 0, 1) * lowKvpBoneBoost);
                }
                inBone = Math.max(inBone, 0.58 * chinInterior * lowKvpBoneBoost);
                softThickness += 0.68 * chinInterior;
                mediastinumDensity = Math.max(mediastinumDensity, 0.40 * chinInterior);
                lungAirFrac *= (1 - 0.78 * chinInterior);
              }
            }
          } else if (ax >= 0.46 && ax <= 0.69 && nyBone >= -0.46 && nyBone <= 0.02) {
            const scapMedBorder = 0.49 + 0.08 * Math.pow((nyBone + 0.22) / 0.24, 2);
            const dScapMed = Math.abs(ax - scapMedBorder);
            if (dScapMed < 0.016) {
              inBone = Math.max(inBone, 0.46 * Math.exp(-Math.pow(dScapMed / 0.010, 2)) * lowKvpBoneBoost);
            } else if (ax > scapMedBorder && ax < 0.66) {
              inBone = Math.max(inBone, 0.20 * lowKvpBoneBoost);
            }
          }

          // 10 Pares de Arcos Costais Posteriores e Anteriores (respondem continuamente à angulação do RC via sinAng)
          if (ax >= 0.065 && ax <= 0.65 && nyBone >= -0.78 && nyBone <= 0.66) {
            let ribBone = 0;
            for (let r = 0; r < 10; r++) {
              const yRibRoot = -0.55 + r * 0.098;
              const ribSpanX = 0.58 - 0.14 * Math.pow(Math.max(0, (3.2 - r) / 3.2), 1.6) - 0.06 * Math.max(0, (r - 6) / 3);
              const xMaxRib = 0.07 + ribSpanX;
              if (ax <= xMaxRib + 0.02) {
                const tR = clamp((ax - 0.07) / Math.max(0.12, ribSpanX), 0, 1);
                const yPost = yRibRoot - 0.032 * Math.sin(tR * Math.PI * 0.85) + (0.095 + 0.012 * r) * Math.pow(tR, 1.85) + 0.06 * sinAng;
                const dPost = Math.abs(nyBone - yPost);
                const wPost = 0.0165 * (1 - 0.15 * tR);
                if (dPost < wPost) {
                  const edgeP = dPost / wPost;
                  const profP = edgeP > 0.64 ? 0.34 : (0.21 + 0.05 * (1 - edgeP));
                  const smoothP = clamp((wPost - dPost) / (edgeSharp * 0.85), 0, 1);
                  ribBone = Math.max(ribBone, profP * smoothP);
                }
                if (r <= 7 && tR >= 0.24) {
                  const yAntOuter = yRibRoot - 0.032 * Math.sin(Math.PI * 0.85) + (0.095 + 0.012 * r);
                  const yAnt = yAntOuter + (0.14 + 0.010 * r) * Math.pow(1 - tR, 1.18) - 0.14 * sinAng;
                  const dAnt = Math.abs(nyBone - yAnt);
                  const wAnt = 0.0155;
                  if (dAnt < wAnt) {
                    const edgeA = dAnt / wAnt;
                    const profA = edgeA > 0.65 ? 0.24 : 0.15;
                    const smoothA = clamp((wAnt - dAnt) / (edgeSharp * 0.9), 0, 1) * clamp((tR - 0.24) / 0.15, 0, 1);
                    ribBone = Math.min(0.46, ribBone + profA * smoothA);
                  }
                }
              }
            }
            if (ribBone > 0) {
              inBone = Math.max(inBone, ribBone * lowKvpBoneBoost);
            }
          }
        }

        // Transmissão local separada por compartimento físico (Tórax PA e Perfil Esquerdo):
        // 1) Ar livre externo (transmissão máxima → preto profundo)
        // 2) Parênquima pulmonar aerado (alta transmissão → cinza escuro c/ trama broncovascular fina)
        // 3) Mediastino / Coração / Aorta / Diafragma (alta atenuação hídrica espessa)
        // 4) Osso cortical e esponjoso (dependente do Efeito Fotoelétrico / kVp)
        let transmission = 1.0 + 0.62 * (1 - inSoft);
        if (inSoft > 0) {
          const wallAtten = (0.48 - 0.12 * kvNorm) * (0.42 + 0.58 * softThickness) * (1 - 0.82 * lungAirFrac);
          transmission *= (1 - clamp(wallAtten, 0, 0.78));
          if (lungAirFrac > 0) {
            transmission *= (1 + 0.46 * lungAirFrac);
          }
          if (vascularDensity > 0) {
            const vascAtten = clamp(vascularDensity * (0.68 + 0.25 * (1 - kvNorm)), 0, 0.58);
            transmission *= (1 - vascAtten);
          }
        }

        // Atenuação de órgãos mediastinais/cardíacos/diafragmáticos/hepáticos:
        // mantém contraste claro em 115–120 kVp e fica subpenetrado em baixo kVp
        if (mediastinumDensity > 0) {
          const medKvpFactor = 0.74 + 0.24 * clamp((95 - kvp) / 45, 0, 1);
          const medAtten = clamp(mediastinumDensity * medKvpFactor, 0, 0.95);
          transmission *= (1 - medAtten);
        }

        // Atenuação óssea cortical e esponjosa (costelas translúcidas em alto kVp, coluna discreta retrocardíaca)
        if (inBone > 0) {
          const effBone = clamp(inBone - fracRadiolucency, 0, 1.15);
          const retroCardiacScale = 1.0 - 0.52 * clamp(mediastinumDensity, 0, 1);
          const thBoneAtten = clamp(boneContrast * (0.28 + 0.68 * effBone) * retroCardiacScale, 0, 0.94);
          transmission *= (1 - thBoneAtten);
        }

        // Brilho radiográfico: áreas atingidas pelos fótons escurecem (0 = preto), osso bloqueia fótons e fica branco (255)
        const doseAtPixel = transmission * visualExposureFactor * heelFactor;
        let brightness = 255 * Math.exp(-doseAtPixel * 1.35);

        // Em baixo kVp, curva de contraste mais íngreme (preto e branco marcado)
        // Em alto kVp, escala longa de cinzas (baixo contraste)
        const gamma = 1.45 - 0.58 * kvNorm;
        brightness = 255 * Math.pow(clamp(brightness / 255, 0, 1), gamma);

        // Se a Grade estiver desligada: névoa cinza (fog) borrando e lavando o contraste da imagem
        const anatomyPresence = inSoft > 0.01 ? 1.0 : 0.35;
        const localFog = scatterFog * anatomyPresence;
        if (!grid) {
          brightness = brightness * (1 - localFog) + 128 * localFog;
        } else {
          brightness = brightness * (1 - localFog) + 120 * localFog;
        }

        // Se mAs for muito alto (ou superexposição além da compensação DR), saturação estourando para o preto
        if (visualExposureFactor > 2.2) {
          const burn = clamp((visualExposureFactor - 2.2) / 3.2, 0, 0.92);
          brightness *= (1 - burn);
        }

        rawBriBuf[idx] = brightness;
      }
    }

    // Passo 2: Aplica Gaussian Blur 2D proporcional à penumbra geométrica + borramento cinético cardíaco em Tórax
    blurPreviewBuffer(rawBriBuf, tmpBriBuf, PW, PH, totalBlurSigmaPx);

    // Realce de nitidez (unsharp mask) no Foco Fino com tempo curto (antes do ruído quântico)
    if (focus === 'fine' && thoraxMotionBlurPx === 0) {
      sharpBlurBuf.set(rawBriBuf);
      blurPreviewBuffer(sharpBlurBuf, tmpBriBuf, PW, PH, 1.0);
      for (let i = 0; i < rawBriBuf.length; i++) {
        rawBriBuf[i] = clamp(rawBriBuf[i] + 0.32 * (rawBriBuf[i] - sharpBlurBuf[i]), 0, 255);
      }
    }

    // Passo 3: Adiciona Ruído Quântico dentro do campo colimado e renderiza a máscara das lâminas de chumbo (colX × colZ) fora
    const shutterPenumbra = focus === 'fine' ? 0.016 : 0.032;
    for (let y = 0; y < PH; y++) {
      const nyRaw = (y / (PH - 1)) * 2 - 1;
      const dyCol = Math.abs(nyRaw) - colFracZ;
      for (let x = 0; x < PW; x++) {
        const nxRaw = (x / (PW - 1)) * 2 - 1;
        const dxCol = Math.abs(nxRaw) - colFracX;
        const outsideDist = Math.max(dxCol, dyCol);
        const i = y * PW + x;

        if (outsideDist >= shutterPenumbra) {
          // Fora do campo colimado: bloqueado pelas lâminas de chumbo (máscara escura não exposta)
          d[i * 4] = 7;
          d[i * 4 + 1] = 13;
          d[i * 4 + 2] = 20;
          d[i * 4 + 3] = 255;
        } else {
          let brightness = rawBriBuf[i];
          brightness += noiseField[i] * noiseAmp * (0.45 + 0.55 * (brightness / 255));
          const v = clamp(Math.round(brightness), 6, 252);
          let r = Math.max(0, v - 4), g = v, b = Math.min(255, v + 8);
          if (outsideDist > -shutterPenumbra) {
            // Transição de penumbra na borda da lâmina do colimador
            const maskMix = clamp((outsideDist + shutterPenumbra) / (2 * shutterPenumbra), 0, 1);
            r = Math.round(r * (1 - maskMix) + 7 * maskMix);
            g = Math.round(g * (1 - maskMix) + 13 * maskMix);
            b = Math.round(b * (1 - maskMix) + 20 * maskMix);
          }
          d[i * 4] = r;
          d[i * 4 + 1] = g;
          d[i * 4 + 2] = b;
          d[i * 4 + 3] = 255;
        }
      }
    }
    pctx.putImageData(prevImg, 0, 0);

    // Coordenadas em pixels da janela retangular colimada no detector
    const colLeftPx = clamp(((1 - colFracX) * 0.5) * PW, 1.5, PW - 3);
    const colTopPx = clamp(((1 - colFracZ) * 0.5) * PH, 1.5, PH - 3);
    const colWpx = clamp(colFracX * PW, 4, PW - 3);
    const colHpx = clamp(colFracZ * PH, 4, PH - 3);

    // Se a Grade estiver desligada, aplica um halo difuso adicional de névoa cinza (fog) restrito ao campo colimado
    if (!grid && Math.abs(projShiftNorm) < 1.5) {
      pctx.save();
      pctx.beginPath();
      pctx.rect(colLeftPx, colTopPx, colWpx, colHpx);
      pctx.clip();
      const cxFog = PW * (0.5 - effShiftNorm * 0.5);
      const fogGrd = pctx.createRadialGradient(cxFog, PH / 2, PW * 0.06, cxFog, PH / 2, PW * 0.62);
      const fogAlpha = ((0.18 + 0.16 * kvNorm) * colScatterFactor).toFixed(2);
      fogGrd.addColorStop(0, `rgba(145, 155, 162, ${fogAlpha})`);
      fogGrd.addColorStop(1, 'rgba(110, 120, 128, 0.03)');
      pctx.fillStyle = fogGrd;
      pctx.fillRect(colLeftPx, colTopPx, colWpx, colHpx);
      pctx.restore();
    }

    // Linha fina tracejada ciano indicando as bordas do campo colimado (colX × colZ)
    pctx.save();
    pctx.strokeStyle = 'rgba(0, 229, 255, 0.72)';
    pctx.lineWidth = 1;
    pctx.setLineDash([4, 3]);
    pctx.strokeRect(colLeftPx, colTopPx, colWpx, colHpx);
    pctx.restore();

    // Retículo discreto do Raio Central (RC) no centro do feixe + marcador anatômico [D] e Região no topo
    pctx.strokeStyle = 'rgba(0, 229, 255, 0.35)';
    pctx.lineWidth = 1;
    pctx.beginPath();
    pctx.moveTo(PW / 2 - 7, PH / 2); pctx.lineTo(PW / 2 + 7, PH / 2);
    pctx.moveTo(PW / 2, PH / 2 - 7); pctx.lineTo(PW / 2, PH / 2 + 7);
    pctx.stroke();

    const projRegDef = REGION_DEFS[activeProjRegion] || regDef;
    const baseShort = regDef?.short || regDef?.name || regDef?.label || 'Tórax PA';
    const baseLabel = regDef?.label || regDef?.name || regDef?.short || 'Tórax PA (Bucky Mural)';
    const baseProjShort = projRegDef?.short || projRegDef?.name || projRegDef?.label || baseShort;
    const regShort = isSupine ? 'TÓRAX AP (DECÚBITO)' : baseShort;
    const regLabel = isSupine ? 'TÓRAX AP (DECÚBITO) (Mesa Bucky — RC em T7)' : baseLabel;
    const projShort = isSupine ? 'TÓRAX AP (DECÚBITO)' : baseProjShort;

    pctx.fillStyle = 'rgba(0, 229, 255, 0.85)';
    pctx.font = '10px "Share Tech Mono", monospace';
    pctx.textAlign = 'left';
    pctx.fillText(projShort.toUpperCase(), 6, 13);

    pctx.fillStyle = 'rgba(215, 245, 255, 0.88)';
    pctx.font = 'bold 13px Arial, Helvetica, sans-serif';
    if (activeProjRegion === 'thorax_lat') {
      pctx.textAlign = 'right';
      pctx.fillText('E', PW - 6, 14);
    } else {
      // No PA (e AP Decúbito), lado esquerdo da imagem = Direito do paciente (Bontrager)
      pctx.textAlign = 'left';
      pctx.fillText('D', 10, 27);
    }

    // Rótulo de colimação no topo (y = 13) alinhado à direita para não cruzar ápices/traqueia nem colidir com o título
    pctx.fillStyle = 'rgba(0, 229, 255, 0.78)';
    pctx.font = '8.5px "Share Tech Mono", monospace';
    pctx.textAlign = 'right';
    const colLabelRightX = activeProjRegion === 'thorax_lat' ? PW - 22 : PW - 6;
    pctx.fillText(`COLIM: ${colX}×${colZ} cm (${Math.round(areaFrac * 100)}%)`, colLabelRightX, 13);
    pctx.textAlign = 'left';

    // Atualiza também a textura da tela 3D do detector digital e espelha o Mini-Preview PiP mobile
    imgCtx.drawImage(prevCanvas, 0, 0, IMG, IMG);
    if (engine3d && engine3d.detTex) engine3d.detTex.needsUpdate = true;
    if (pipCtx) pipCtx.drawImage(prevCanvas, 0, 0, pipCanvas.width, pipCanvas.height);

    // ---- Passo 4: Avaliação Diagnóstica Contextual — Rotina de Tórax (PA e Perfil Esquerdo · Bontrager Cap. 2) ----
    const absOff = Math.abs(rcOffsetCm);
    const colHalfCmX = colX * 0.5;
    const fColClip = absOff <= colHalfCmX * 0.75 ? 1.0 : clamp(1 - (absOff - colHalfCmX * 0.75) / Math.max(3.5, colHalfCmX * 0.35), 0, 1);
    const fBeam = (absOff <= 7.5 ? 1.0 : clamp(1 - (absOff - 7.5) / 6.5, 0, 1)) * fColClip;

    // Métricas físicas de exposição no detector (IEC 62494-1: EI e DI) calculadas ANTES da nota diagnóstica
    const estContrast = absOff > 13.5 ? 0 : clamp((boneContrast * (grid ? 1 : (0.52 + 0.18 * (1 - areaFrac)))) * 100, 8, 98);
    const estSPR = (0.9 + 0.9 * kvNorm) * colScatterFactor * (grid ? 0.16 : 1.0);
    const estEI = Math.round(exposureFactor * 360);
    const estDI = 10 * Math.log10(Math.max(10, estEI) / EI_TARGET);
    const absDI = Math.abs(estDI);
    const relExpPct = (estEI / EI_TARGET) * 100;
    const diStr = (estDI >= 0 ? '+' : '') + estDI.toFixed(1);

    // Sensibilidade imediata ao desvio de mAs e DI (IEC 62494-1) por incidência
    const isLatProj = activeProjRegion === 'thorax_lat';
    const targetKv = isLatProj ? 125 : 115;
    const targetMas = isLatProj ? 8 : 4;
    const masRatio = mas / targetMas;
    const absMasDiff = Math.abs(mas - targetMas);
    const isOverExp = estDI > 0.25 || (Math.abs(estDI) <= 0.25 && mas > targetMas);

    let expSeverity = 'ideal'; // 'ideal' | 'mild' | 'moderate' | 'critical'
    let expPenalty = 0;
    let expCap = 100;

    const isCriticalMas = isLatProj ? (mas <= 3.5 || mas >= 16) : (mas <= 1.5 || mas >= 9);
    const isCriticalExp = isCriticalMas || absDI >= 3.2 || relExpPct < 45 || relExpPct > 220;
    const isModerateMas = isLatProj ? (mas <= 5 || mas >= 12) : (mas <= 2.5 || mas >= 6);
    const isModerateExp = absDI >= 1.8 || isModerateMas || masRatio <= 0.62 || masRatio >= 1.48;

    if (absMasDiff <= 0.3 && absDI <= 0.8) {
      expSeverity = 'ideal';
      expPenalty = 0;
      expCap = 100;
    } else if (isCriticalExp) {
      expSeverity = 'critical';
      if (isOverExp) {
        const overMag = Math.max(absDI - 3.2, (masRatio - 2.0) * 2.2, 0);
        expPenalty = Math.round(65 + clamp(overMag * 7.5, 0, 24));
        expCap = Math.round(clamp(34 - overMag * 8.5, 10, 34));
      } else {
        const underMag = Math.max(absDI - 3.2, (0.45 - masRatio) * 4.0, 0);
        expPenalty = Math.round(62 + clamp(underMag * 5.5, 0, 22));
        expCap = Math.round(clamp(36 - underMag * 3.8, 18, 36));
      }
    } else if (isModerateExp) {
      expSeverity = 'moderate';
      const modT = clamp(Math.max((absDI - 1.8) / 1.4, (Math.abs(masRatio - 1) - 0.45) / 0.55), 0, 1);
      expPenalty = Math.round(35 + 20 * modT); // -35% a -55%
      expCap = 64;
    } else {
      expSeverity = 'mild';
      const mildT = clamp(Math.max((absDI - 0.8) / 1.0, (Math.abs(masRatio - 1) - 0.08) / 0.35), 0, 1);
      expPenalty = Math.round(12 + 10 * mildT); // -12% a -22%
      expCap = 88;
    }

    // Tag dedicada de mAs / Exposição (EI/DI)
    let expTagHtml = '';
    if (expSeverity === 'ideal') {
      expTagHtml = `<span class="ptag ok">${mas} mAs (Exposição Ideal)</span>`;
    } else if (expSeverity === 'critical') {
      expTagHtml = isOverExp
        ? `<span class="ptag err">${mas} mAs (Superexposição Crítica / Queimada)</span>`
        : `<span class="ptag err">${mas} mAs (Subexposição Crítica / Ruído Quântico)</span>`;
    } else if (expSeverity === 'moderate') {
      expTagHtml = isOverExp
        ? `<span class="ptag warn">${mas} mAs (Superexposição Moderada · ALARA)</span>`
        : `<span class="ptag warn">${mas} mAs (Subexposição Moderada · Ruído)</span>`;
    } else {
      expTagHtml = isOverExp
        ? `<span class="ptag warn">${mas} mAs (Dose Elevada · ALARA)</span>`
        : `<span class="ptag warn">${mas} mAs (Subexposição Leve)</span>`;
    }

    let fracDetectPct = 0;
    const reasons = [];
    const tags = [];
    tags.push(`<span class="ptag ok">Incidência: ${projShort}</span>`);

    const prevBadgeEl = $('prevBadge');
    const fracTitleEl = $('fracTitleOut');
    const fracPctEl = $('fracPctOut');
    const fracBarEl = $('barFracDet');
    const fracMsgEl = $('fracDiagMsg');

    const maxTimeMs = isLatProj ? 30 : 25;

    if (isLatProj) {
      // ==================== AVALIAÇÃO CLÍNICA CONTEXTUAL: TÓRAX PERFIL ESQUERDO (BONTRAGER CAP. 2) ====================
      if (prevBadgeEl) prevBadgeEl.textContent = 'Bontrager Cap. 2 · Tórax Perfil Esq.';
      if (fracTitleEl) fracTitleEl.textContent = 'Qualidade Diagnóstica — Perfil Esquerdo (0% a 100%)';

      // 1. Alta Tensão Lateral (115–125 kVp, ideal 125 kVp): exige maior penetração que o PA para igualar o "sinal da coluna" torácica
      const fKvpLat = kvp >= 115
        ? 1.0
        : (kvp >= 90 ? 0.55 + 0.45 * ((kvp - 90) / 25) : Math.max(0.14, 0.14 + 0.41 * clamp((kvp - 50) / 40, 0, 1)));
      // 2. Tempo de Exposição Curto (≤ 30 ms, ideal 27 ms com 300 mA e 8 mAs)
      const fTimeLat = expTimeMs <= 30
        ? 1.0
        : Math.max(0.18, 1.0 - clamp((expTimeMs - 30) / 140, 0, 0.82));
      // 3. Bucky Mural a 180 cm com lado esquerdo encostado (reduz magnificação do coração e borramento dos vasos)
      const fSidLat = (sid >= 165 ? 1.0 : 0.45 + 0.55 * clamp((sid - 100) / 65, 0, 1)) * (receptor === 'wall' ? 1.0 : 0.72);
      // 4. Grade Antidifusora e colimação AP torácica lateral (ideal ~28×43 cm)
      const fGridLat = grid ? 1.0 : 0.34;
      const fColCoverLat = (colX >= 24 && colZ >= 35) ? 1.0 : clamp((colX / 24) * (colZ / 35), 0.35, 1.0);

      const rawLat = fBeam * fColCoverLat * (0.36 * fKvpLat + 0.34 * fTimeLat + 0.30 * fSidLat) * fKvpLat * fTimeLat * fSidLat * fGridLat;
      const scenLatPenalty = isLatRotErr ? 0.505 : (isScapOver ? 0.524 : (isExpErr ? 0.60 : 1.0));
      const baseLatScore = Math.round(clamp(Math.pow(rawLat, 0.46) * 100 * scenLatPenalty, 0, 100));
      fracDetectPct = Math.round(clamp(Math.min(baseLatScore - expPenalty, expCap), 0, 100));

      if (isLatRotErr) {
        reasons.push(`<b>Erro 2 no Perfil (Ortostase Direita + Rotação 16° · DOFi cardíaca ${dofiHeartCm} cm)</b>: apoiar o lado direito afasta o coração esquerdo do receptor gerando <b>magnificação cardíaca (falsa cardiomegalia)</b>, e a obliquidade causa <b>duplicação dos arcos costais posteriores e das cúpulas diafragmáticas</b>`);
      } else if (isScapOver) {
        reasons.push('<b>Erro 3 no Perfil (Braços Abaixados)</b>: os úmeros e partes moles dos braços sobrepõem-se aos ápices pulmonares e ao espaço retroesternal — eleve os braços acima da cabeça!');
      } else if (isExpErr) {
        reasons.push('<b>Erro 1 (Sem 2ª Inspiração / Expiração)</b>: cúpulas diafragmáticas elevadas (7–8 costelas), <b>bases pulmonares hipoventiladas (falsa congestão)</b> e alargamento aparente da silhueta cardíaca');
      }

      if (absOff > 12.5) {
        reasons.push(`o feixe passou fora do plano médio coronal em <b>T7</b> (offset = ${rcOffsetCm >= 0 ? '+' : ''}${rcOffsetCm.toFixed(0)} cm) — centralize o RC`);
      } else {
        if (expSeverity === 'critical') {
          if (isOverExp) {
            reasons.push(`<b>superexposição severa (${mas} mAs · ${Math.round(relExpPct)}% do alvo)</b> com saturação/queima da imagem radiolúcida e <b>violação crítica de dose (ALARA)</b> — reduza para <b>${targetMas} mAs</b>`);
          } else {
            reasons.push(`<b>subexposição severa (${mas} mAs · ${Math.round(relExpPct)}% do alvo)</b> com <b>ruído quântico extremo (moteado)</b> comprometendo o espaço retrocardíaco e a coluna — ajuste para <b>${targetMas} mAs</b>`);
          }
        } else if (expSeverity === 'moderate') {
          if (isOverExp) {
            reasons.push(`<b>superexposição moderada (${mas} mAs)</b> escurece excessivamente o espaço retroesternal e eleva a dose ao paciente (ALARA) — ideal <b>${targetMas} mAs</b>`);
          } else {
            reasons.push(`<b>subexposição moderada (${mas} mAs)</b> aumenta o ruído quântico sobre a coluna torácica — ajuste para <b>${targetMas} mAs</b>`);
          }
        } else if (expSeverity === 'mild') {
          if (isOverExp) {
            reasons.push(`<b>dose levemente elevada (${mas} mAs)</b> fora da faixa ideal (ALARA) — ajuste para <b>${targetMas} mAs</b>`);
          } else {
            reasons.push(`<b>subexposição leve (${mas} mAs)</b> reduz a relação sinal-ruído — ajuste para <b>${targetMas} mAs</b>`);
          }
        }
        if (kvp < 115) {
          reasons.push(`<b>${kvp} kVp é baixo para Perfil Esquerdo</b>: a espessura látero-lateral exige <b>115–125 kVp (ideal ${targetKv} kVp)</b> para penetrar os espaços retroesternal/retrocardíaco e mostrar o <b>sinal da coluna</b>`);
        }
        if (expTimeMs > 30) {
          reasons.push(`<b>tempo longo (${expTimeMs.toFixed(0)} ms)</b> gera borramento cinético do coração e hilos pulmonares — use <b>300–600 mA e ${targetMas} mAs (≤ 27 ms)</b>`);
        }
        if (sid < 165) {
          reasons.push(`<b>DFoFi curta (${sid} cm) ${isSupine ? 'na Mesa' : 'no Mural'}</b> amplia a silhueta cardíaca — mantenha <b>Bucky Mural (90°) e DFoFi 180 cm</b>`);
        }
        if (Math.abs(deltaDeg) >= 5) {
          reasons.push(`<b>Angulação do tubo (${deltaDeg >= 0 ? '+' : ''}${deltaDeg.toFixed(1).replace('.', ',')}°)</b> inclina as estruturas torácicas e altera a projeção do Raio Central`);
        }
        if (!grid) {
          reasons.push(`<b>Grade Antidifusora desligada</b>: em ${targetKv} kVp lateral o espalhamento Compton apaga os seios costofrênicos posteriores`);
        }
        if (colX < 24 || colZ < 35) {
          reasons.push(`colimação fechada demais (<b>${colX}×${colZ} cm</b>) corta o esterno ou os seios costofrênicos posteriores — use <b>28×43 cm</b>`);
        }
      }

      if (kvp >= 115) tags.push(`<span class="ptag ok">${kvp} kVp (Penetração Lateral)</span>`);
      else tags.push(`<span class="ptag err">${kvp} kVp Baixo (Subpenetrado)</span>`);

      if (expTimeMs <= 30) tags.push(`<span class="ptag ok">Tempo ${expTimeMs.toFixed(0)} ms (Coração Nítido)</span>`);
      else tags.push(`<span class="ptag err">Tempo ${expTimeMs.toFixed(0)} ms (Borramento Cinético)</span>`);

      tags.push(expTagHtml);
      if (curMa >= 500) tags.push(`<span class="ptag warn">Alto mA (${curMa} mA · Maior Desgaste do Filamento)</span>`);
      if (focus === 'fine') tags.push('<span class="ptag warn">Foco Fino (0,6 mm · Limita mA ≤ 200 / Uso em Extremidades)</span>');

      if (receptor === 'wall' && sid >= 165) tags.push(`<span class="ptag ok">Mural ${sid} cm · Esq. Encostado</span>`);
      else if (receptor === 'wall' && sid < 165) tags.push(`<span class="ptag warn">DFoFi curta (${sid} cm) no Mural</span>`);
      else if (isSupine && sid < 165) tags.push(`<span class="ptag warn">DFoFi curta (${sid} cm) na Mesa</span>`);

    } else {
      // ==================== AVALIAÇÃO CLÍNICA CONTEXTUAL: TÓRAX PA / AP DECÚBITO (BONTRAGER CAP. 2) ====================
      if (prevBadgeEl) prevBadgeEl.textContent = isSupine ? 'TÓRAX AP (DECÚBITO)' : 'Bontrager Cap. 2 · Tórax PA';
      if (fracTitleEl) fracTitleEl.textContent = isSupine ? 'Qualidade Diagnóstica — TÓRAX AP (DECÚBITO) (0% a 100%)' : 'Qualidade Diagnóstica Torácica PA (0% a 100%)';

      // 1. Alta Tensão (105–125 kVp, ideal 115 kVp): transparência costal e escala longa de cinzas para ver o parênquima pulmonar
      const fKvpTh = kvp >= 105
        ? 1.0
        : (kvp >= 85 ? 0.55 + 0.45 * ((kvp - 85) / 20) : Math.max(0.14, 0.14 + 0.41 * clamp((kvp - 50) / 35, 0, 1)));
      // 2. Tempo de Exposição Curto (≤ 25 ms, ideal 10 ms com 400 mA e 4 mAs): evita borramento cinético cardíaco
      const fTimeTh = expTimeMs <= 25
        ? 1.0
        : Math.max(0.18, 1.0 - clamp((expTimeMs - 25) / 140, 0, 0.82));
      // 3. Telerradiografia com DFoFi de 180 cm em Bucky Mural (90°): evita ampliação cardíaca (cardiomegalia falsa)
      const fSidTh = (sid >= 165 ? 1.0 : 0.45 + 0.55 * clamp((sid - 100) / 65, 0, 1)) * (receptor === 'wall' ? 1.0 : 0.72);
      // 4. Grade Antidifusora ligada e cobertura de colimação (35×43 cm)
      const fGridTh = grid ? 1.0 : 0.36;
      const fColCoverTh = (colX >= 30 && colZ >= 35) ? 1.0 : clamp((colX / 30) * (colZ / 35), 0.35, 1.0);

      const rawTh = fBeam * fColCoverTh * (0.36 * fKvpTh + 0.34 * fTimeTh + 0.30 * fSidTh) * fKvpTh * fTimeTh * fSidTh * fGridTh;
      const scenPaPenalty = isSupine ? 0.48 : (isExpErr ? 0.46 : (isScapOver ? 0.68 : 1.0));
      const basePaScore = Math.round(clamp(Math.pow(rawTh, 0.46) * 100 * scenPaPenalty, 0, 100));
      fracDetectPct = Math.round(clamp(Math.min(basePaScore - expPenalty, expCap), 0, 100));

      if (isSupine) {
        reasons.push(`<b>Decúbito AP na Mesa (DOFi cardíaca ~14 cm · ${sid} cm)</b>: compressão visceral eleva o diafragma (~8 costelas), redistribui vasos para os ápices (cefalização) e gera <b>cardiomegalia falsa</b> pelo coração anterior longe do detector`);
      } else if (isExpErr) {
        reasons.push('<b>Erro 1 (Sem 2ª Inspiração + Rotação PA)</b>: apenas 7–8 costelas posteriores visíveis, cúpulas diafragmáticas elevadas, <b>bases pulmonares hipoventiladas (falsa congestão)</b> e coração alargado, somados à <b>rotação do tronco com assimetria das articulações esternoclaviculares (clavículas desalinhadas em relação aos processos espinhosos)</b> e distorção do mediastino');
      } else if (isScapOver) {
        reasons.push('<b>Erro 3 (Braços Soltos + Queixo Baixo)</b>: bordas mediais das <b>escápulas invadem</b> os pulmões e o <b>mento em "U" (queixo baixo) sobrepõe</b> os ápices pulmonares');
      }

      if (absOff > 12.5) {
        reasons.push(`o feixe passou fora do centro do <b>Tórax em T7</b> (offset = ${rcOffsetCm >= 0 ? '+' : ''}${rcOffsetCm.toFixed(0)} cm) — centralize o RC`);
      } else {
        if (expSeverity === 'critical') {
          if (isOverExp) {
            reasons.push(`<b>superexposição severa (${mas} mAs · ${Math.round(relExpPct)}% do alvo)</b> com saturação/queima da imagem radiolúcida e <b>dose excessiva ao paciente (ALARA)</b> — reduza para <b>4 mAs</b>`);
          } else {
            reasons.push(`<b>subexposição severa (${mas} mAs · ${Math.round(relExpPct)}% do alvo)</b> com <b>ruído quântico extremo (moteado)</b> impossibilitando avaliação confiável do parênquima — ajuste para <b>4 mAs</b>`);
          }
        } else if (expSeverity === 'moderate') {
          if (isOverExp) {
            reasons.push(`<b>superexposição moderada (${mas} mAs)</b> escurece excessivamente os campos pulmonares e eleva a dose (ALARA) — ideal <b>4 mAs</b>`);
          } else {
            reasons.push(`<b>subexposição moderada (${mas} mAs)</b> gera ruído quântico (moteado) sobre o parênquima — ajuste para <b>4 mAs</b>`);
          }
        } else if (expSeverity === 'mild') {
          if (isOverExp) {
            reasons.push(`<b>dose levemente elevada (${mas} mAs)</b> acima do protocolo ALARA — ideal <b>4 mAs</b>`);
          } else {
            reasons.push(`<b>subexposição leve (${mas} mAs)</b> aumenta discretamente o ruído quântico — ideal <b>4 mAs</b>`);
          }
        }
        if (kvp < 100) {
          reasons.push(`<b>${kvp} kVp é baixo para Tórax PA</b>: o predomínio Fotoelétrico deixa as <b>costelas brancas e opacas</b> sobre os pulmões e não penetra o mediastino — use <b>105–125 kVp (ideal 115 kVp)</b>`);
        }
        if (expTimeMs > 25) {
          reasons.push(`<b>tempo longo (${expTimeMs.toFixed(0)} ms em ${curMa} mA)</b> borra a <b>silhueta cardíaca</b> pelos batimentos — use <b>300–600 mA e 4 mAs (≤ 13 ms)</b>`);
        }
        if (sid < 165) {
          reasons.push(`<b>DFoFi curta (${sid} cm) ${isSupine ? 'na Mesa' : 'no Mural'}</b> aumenta a magnificação geométrica do coração gerando <b>cardiomegalia falsa</b> — mantenha <b>DFoFi 180 cm</b>`);
        }
        if (Math.abs(deltaDeg) >= 5) {
          reasons.push(`<b>Angulação do tubo (${deltaDeg >= 0 ? '+' : ''}${deltaDeg.toFixed(1).replace('.', ',')}°)</b> desloca as clavículas e altera a inclinação dos arcos costais (efeito ápico-lordótico)`);
        }
        if (!grid) {
          reasons.push(`<b>Grade Antidifusora desligada</b>: em alta tensão torácica o espalhamento Compton gera forte névoa (fog)`);
        }
        if (colX < 30 || colZ < 35) {
          reasons.push(`colimação muito fechada (<b>${colX}×${colZ} cm</b>) corta os seios costofrênicos ou ápices — use <b>35×43 cm</b>`);
        }
      }

      if (kvp >= 105) tags.push(`<span class="ptag ok">${kvp} kVp (Transparência Costal)</span>`);
      else tags.push(`<span class="ptag err">${kvp} kVp Baixo (Costelas Opacas)</span>`);

      if (expTimeMs <= 25) tags.push(`<span class="ptag ok">Tempo ${expTimeMs.toFixed(0)} ms (Coração Nítido)</span>`);
      else tags.push(`<span class="ptag err">Tempo ${expTimeMs.toFixed(0)} ms (Borramento Cardíaco)</span>`);

      tags.push(expTagHtml);
      if (curMa >= 500) tags.push(`<span class="ptag warn">Alto mA (${curMa} mA · Maior Desgaste do Filamento)</span>`);
      if (focus === 'fine') tags.push('<span class="ptag warn">Foco Fino (0,6 mm · Limita mA ≤ 200 / Uso em Extremidades)</span>');

      if (receptor === 'wall' && sid >= 165) tags.push(`<span class="ptag ok">Mural ${sid} cm (Sem Cardiomegalia)</span>`);
      else if (receptor === 'wall' && sid < 165) tags.push(`<span class="ptag warn">DFoFi curta (${sid} cm) no Mural</span>`);
      else if (isSupine && sid < 165) tags.push(`<span class="ptag warn">DFoFi curta (${sid} cm) na Mesa</span>`);
    }

    // Regra absoluta para selo 'Padrão Ouro', título de 'Rejeição Técnica' e cores da barra/card
    const hasAnyAlert = reasons.length > 0 || expSeverity !== 'ideal' || absDI > 1.0 || expTimeMs > maxTimeMs || !grid || isSupine || isLatRotErr || isExpErr || isScapOver || absOff > 4.5;
    const isExpRejection = (fracDetectPct < 50 && expSeverity !== 'ideal') || expSeverity === 'critical';
    const isGoldStandard = fracDetectPct >= 92 && !hasAnyAlert && !isExpRejection;

    if (fracMsgEl) {
      if (isGoldStandard) {
        if (isLatProj) {
          fracMsgEl.innerHTML = `<b>Padrão Ouro Perfil Esquerdo (${fracDetectPct}%):</b> Lado esquerdo no mural (coração próximo ao detector) + braços elevados + <b>${kvp} kVp</b> + <b>${expTimeMs.toFixed(0)} ms (${mas} mAs)</b> demonstram espaços retroesternal e retrocardíaco, cúpulas diafragmáticas e seio costofrênico posterior!`;
        } else {
          fracMsgEl.innerHTML = `<b>Padrão Ouro Tórax PA (${fracDetectPct}%):</b> 2ª inspiração (10–11 costelas), ${pathology === 'pneumonia' ? 'seios costofrênicos incluídos' : 'seios costofrênicos em "V" livres'}, mãos no quadril abduzindo escápulas, <b>${kvp} kVp</b> + <b>${expTimeMs.toFixed(0)} ms (${mas} mAs)</b> em <b>${curMa} mA</b> + <b>DFoFi ${sid} cm</b>!`;
        }
      } else if (isExpRejection) {
        const rejDetail = reasons.length > 0
          ? reasons.join('; ')
          : (isOverExp
            ? `<b>superexposição severa (${mas} mAs)</b> com saturação/queima da imagem e dose excessiva ao paciente (ALARA)`
            : `<b>subexposição severa (${mas} mAs)</b> com ruído quântico (moteado) comprometendo o diagnóstico`);
        fracMsgEl.innerHTML = `<b>Rejeição Técnica — Exame Não Diagnóstico (${fracDetectPct}%):</b> ${rejDetail}.`;
      } else {
        const ctxName = isLatProj ? 'Perfil Esquerdo' : (isSupine ? 'TÓRAX AP (DECÚBITO)' : 'Tórax PA');
        fracMsgEl.innerHTML = `<b>Alerta Clínico ${ctxName} (${fracDetectPct}%):</b> ${reasons.join('; ')}.`;
      }
    }

    if (isSupine) tags.push('<span class="ptag err">TÓRAX AP (DECÚBITO) · Elevação Diafragmática Visceral + Coração Longe do RI</span>');
    else if (isLatRotErr) tags.push('<span class="ptag err">Erro 2: Ortostase Direita (DOFi 14 cm) + Rotação · Falsa Cardiomegalia + Costelas Duplicadas</span>');
    else if (isExpErr && !isLatProj) {
      tags.push('<span class="ptag err">Erro 1: Expiração (7–8 Costelas · Bases Hipoventiladas / Falsa Congestão)</span>');
      tags.push('<span class="ptag err">Rotação PA (Clavículas Assimétricas)</span>');
    }
    else if (isExpErr) tags.push('<span class="ptag err">Erro 1: Expiração (7–8 Costelas · Bases Hipoventiladas / Falsa Congestão)</span>');
    else if (isScapOver && isLatProj) tags.push('<span class="ptag err">Erro 3 no Perfil (Braços Abaixados): Úmero Sobreposto nos Ápices e Espaço Retroesternal</span>');
    else if (isScapOver) tags.push('<span class="ptag err">Erro 3: Escápulas nos Pulmões + Queixo em "U" nos Ápices</span>');
    else tags.push(`<span class="ptag ok">2ª Inspiração (10 Costelas) · Seios Costofrênicos ${pathology === 'pneumonia' ? 'Incluídos' : 'Livres'}</span>`);
    if (Math.abs(deltaDeg) >= 5) tags.push(`<span class="ptag warn">Angulação RC ${deltaDeg >= 0 ? '+' : ''}${deltaDeg.toFixed(1).replace('.', ',')}°</span>`);

    // Atualiza barra e cor do indicador contextual (0% a 100%):
    // Verde apenas para >= 92% sem erros críticos; Amarelo/Âmbar para 60%–91%; Vermelho para < 60% ou não diagnóstico
    if (fracPctEl) fracPctEl.textContent = `${fracDetectPct}%`;
    if (fracBarEl) fracBarEl.style.width = `${fracDetectPct}%`;

    const isRedTier = fracDetectPct < 60 || isExpRejection;
    const isGreenTier = fracDetectPct >= 92 && !hasAnyAlert && !isRedTier;
    const isOrangeMod = !isRedTier && !isGreenTier && expSeverity === 'moderate';

    const qualColor = isGreenTier ? 'var(--green)' : (isRedTier ? 'var(--red)' : 'var(--amber)');
    const qualBg = isGreenTier
      ? 'linear-gradient(90deg, #128052, #39ff9f)'
      : (isRedTier
        ? 'linear-gradient(90deg, #a81028, #ff3b5c)'
        : (isOrangeMod ? 'linear-gradient(90deg, #c65300, #ff8c2b)' : 'linear-gradient(90deg, #b87800, #ffb020)'));
    const qualShadow = isGreenTier ? '0 0 8px #39ff9f' : (isRedTier ? '0 0 8px #ff3b5c' : '0 0 8px #ffb020');
    const qualCls = isGreenTier ? 'frac-msg ok' : (isRedTier ? 'frac-msg err' : 'frac-msg warn');
    if (fracPctEl) fracPctEl.style.color = qualColor;
    if (fracBarEl) {
      fracBarEl.style.background = qualBg;
      fracBarEl.style.boxShadow = qualShadow;
    }
    if (fracMsgEl) fracMsgEl.className = qualCls;
    const pipRegEl = $('mobilePipReg'), pipQualEl = $('mobilePipQual'), pipBoxEl = $('mobilePip');
    if (pipRegEl) pipRegEl.textContent = isLatProj ? 'Perfil' : (isSupine ? 'AP Dec.' : 'PA');
    if (pipQualEl) {
      pipQualEl.textContent = `${fracDetectPct}%`;
      pipQualEl.style.color = qualColor;
    }
    if (pipBoxEl) pipBoxEl.style.borderColor = qualColor;

    const maxIdealColX = isLatProj ? 32 : 38;
    if (colX <= maxIdealColX && colZ <= 43) {
      tags.push(`<span class="ptag ok">Colimação Torácica ${colX}×${colZ} cm (ALARA)</span>`);
    } else {
      tags.push(`<span class="ptag warn">Campo Aberto ${colX}×${colZ} cm (+Espalhamento)</span>`);
    }

    if (absOff > 13.5) {
      tags.push(`<span class="ptag err">Feixe Fora de ${regShort} (${rcOffsetCm >= 0 ? '+' : ''}${rcOffsetCm.toFixed(0)} cm)</span>`);
    } else if (absOff > 4.5) {
      tags.push(`<span class="ptag warn">Descentralizado (${rcOffsetCm >= 0 ? '+' : ''}${rcOffsetCm.toFixed(0)} cm)</span>`);
    } else {
      tags.push('<span class="ptag ok">RC Centralizado em T7</span>');
    }

    if (pathology !== 'normal' && PATHOLOGY_INFO[pathology]) {
      tags.push(`<span class="ptag path">${PATHOLOGY_INFO[pathology].tagLabel}</span>`);
    }

    const pathOverlayNote = pathology !== 'normal' && PATHOLOGY_INFO[pathology] ? ` · ${PATHOLOGY_INFO[pathology].badge}` : '';
    setHtml('previewTags', tags.join(''));
    setHtml('detOverlay', `${projShort} · ${kvp} kVp · ${curMa} mA × ${expTimeMs.toFixed(0)} ms = ${mas} mAs · Foco ${focus === 'fine' ? '0,6' : '1,2'} mm<br>${receptor === 'wall' ? 'Bucky Mural (90°)' : 'Mesa Bucky (0°)'} · DFoFi ${sid} cm · Colim. ${colX}×${colZ} cm · Qualidade: ${fracDetectPct}%${pathOverlayNote}`);

    // Atualiza métricas estimadas em tempo real (EI, DI, Contraste e SPR coerentes com a avaliação acima)
    setText('rEI', fmt(estEI));
    setText('rDI', diStr);
    setText('rCon', estContrast.toFixed(0) + ' %');
    setText('rSPR', estSPR.toFixed(2));

    const msg = $('diMsg');
    if (msg) {
      if (absOff > 13.5) {
        msg.className = 'di-msg hi';
        msg.textContent = `Feixe angulado passou fora de ${regShort} (offset = ${rcOffsetCm >= 0 ? '+' : ''}${rcOffsetCm.toFixed(1).replace('.', ',')} cm): ative "Travar RC no Centro Anatômico"!`;
      } else if (expSeverity === 'critical') {
        msg.className = 'di-msg hi';
        if (isOverExp) {
          msg.textContent = sid < 140 && mas >= 3.5
            ? `Superexposição crítica pela Lei 1/d² em ${sid} cm (${mas} mAs): violação ALARA; aumente DFoFi para 180 cm ou reduza o mAs.`
            : `Superexposição crítica (${mas} mAs · ${Math.round(relExpPct)}% do alvo): imagem queimada/saturada e dose excessiva (ALARA) — reduza para ${targetMas} mAs.`;
        } else {
          msg.textContent = `Subexposição crítica (${mas} mAs · ${Math.round(relExpPct)}% do alvo): ruído quântico extremo (moteado) — aumente para ${targetMas} mAs.`;
        }
      } else if (kvp < (isLatProj ? 110 : 100) || expTimeMs > maxTimeMs) {
        msg.className = 'di-msg hi';
        msg.textContent = `Tórax inadequado: ${kvp < (isLatProj ? 110 : 100) ? `${kvp} kVp deixa costelas opacas sobre o pulmão` : ''}${kvp < (isLatProj ? 110 : 100) && expTimeMs > maxTimeMs ? ' e ' : ''}${expTimeMs > maxTimeMs ? `tempo de ${expTimeMs.toFixed(0)} ms borra a silhueta cardíaca` : ''}. Clique em "Aplicar Técnica Padrão"!`;
      } else if (expSeverity === 'moderate' || expSeverity === 'mild') {
        msg.className = 'di-msg lo';
        msg.textContent = isOverExp
          ? `${expSeverity === 'moderate' ? 'Superexposição moderada' : 'Dose levemente elevada'} (${mas} mAs): fora do alvo ALARA — ajuste para ${targetMas} mAs.`
          : `${expSeverity === 'moderate' ? 'Subexposição moderada' : 'Subexposição leve'} (${mas} mAs): ruído quântico aumentado — ajuste para ${targetMas} mAs.`;
      } else if (absOff > 4.5) {
        msg.className = 'di-msg lo';
        msg.textContent = `${regShort} deslocado para a borda (offset = ${rcOffsetCm >= 0 ? '+' : ''}${rcOffsetCm.toFixed(1).replace('.', ',')} cm) com alongamento de ${elongation.toFixed(2).replace('.', ',')}×.`;
      } else if (!grid) {
        msg.className = 'di-msg lo';
        msg.textContent = `Grade desligada: fótons vermelhos (Compton) geram névoa cinza (fog). Colimação ${colX}×${colZ} cm reduz área irradiada para ${Math.round(areaFrac * 100)}%.`;
      } else {
        msg.className = 'di-msg ok';
        msg.textContent = `${regLabel} · ${curMa} mA × ${expTimeMs.toFixed(0)} ms = ${mas} mAs · Colim. ${colX}×${colZ} cm · DFoFi ${sid} cm.`;
      }
    }

    const latChangesEl = $('latChangesBox');
    if (latChangesEl) latChangesEl.hidden = !isLatProj;
  }

    /**
     * Módulo 2 — Relatório Físico em Tempo Real:
     * Calcula a proporção aproximada de Efeito Fotoelétrico vs. Efeito Compton com base no kVp selecionado,
     * além da Intensidade pela Lei do Inverso do Quadrado da Distância, Magnificação, Offset do RC e Alongamento.
     */
  function updatePhysicsReport() {
    const { kvp, sid, tubeAngle, tubePos, receptor, region, buckyPos } = state;
    const colX = state.colX || 35, colZ = state.colZ || 43;
    const areaFrac = (colX * colZ) / (43 * 43);
    const regDef = REGION_DEFS[region] || REGION_DEFS.thorax_pa;
    const isSupineGeo = (receptor === 'table' || (region !== 'thorax_lat' && state.clinicalScenario === 'err_supine'));
    const regShort = isSupineGeo ? 'TÓRAX AP (DECÚBITO)' : (regDef?.short || regDef?.name || regDef?.label || 'Tórax PA');
    const em = meanEnergy(); // energia média efetiva do feixe (keV)
    // Ponderação tecidual média (tecido mole + osso cortical) na energia média do feixe
    const muSoft = muAt(em, 1, { pe: 0, c: 0 });
    const muBone = muAt(em, 2, { pe: 0, c: 0 });
    const peTotal = muSoft.pe * 0.65 + muBone.pe * 0.35;
    const coTotal = muSoft.c * 0.65 + muBone.c * 0.35;
    const pctPE = clamp(Math.round((peTotal / (peTotal + coTotal)) * 100), 4, 96);
    const pctCO = 100 - pctPE;

    setText('physKvpInfo', `${kvp} kVp (Ē ≈ ${em.toFixed(0)} keV)`);
    setText('theoPE', `${pctPE}%`);
    setText('theoCO', `${pctCO}%`);
    setWidth('barTheoPE', `${pctPE}%`);
    setWidth('barTheoCO', `${pctCO}%`);

    if (kvp <= 60) {
      setHtml('theoDesc', `Em <b>${kvp} kVp</b>, domina o <b style="color:#ffd700">Efeito Fotoelétrico (${pctPE}%)</b> nos átomos de Ca do osso: alto contraste radiográfico, porém maior dose absorvida pelo paciente.`);
    } else if (kvp >= 90) {
      setHtml('theoDesc', `Em <b>${kvp} kVp</b>, domina o <b style="color:#ff2a4b">Efeito Compton (${pctCO}%)</b>: menor contraste (mais tons de cinza) e maior radiação espalhada oblíqua (exige Grade Antidifusora).`);
    } else {
      setHtml('theoDesc', `Em <b>${kvp} kVp</b>, equilíbrio entre absorção <b style="color:#ffd700">Fotoelétrica (${pctPE}%)</b> no osso e espalhamento <b style="color:#ff2a4b">Compton (${pctCO}%)</b> nos tecidos moles.`);
    }

    // --- Cálculos Geométricos em Tempo Real (DFoFi / SID, Lei do Inverso do Quadrado, Magnificação, Offset e Alongamento) ---
    const invSqPct = Math.pow(100 / sid, 2) * 100; // 100% em 100 cm → 30,9% em 180 cm
    const isLatRotGeo = (receptor === 'wall' && state.region === 'thorax_lat' && (state.clinicalScenario === 'err_supine' || state.clinicalScenario === 'err_lat_rot'));
    const dofiCm = receptor === 'table' ? 16 : (state.region === 'thorax_lat' ? 20 : 12);
    const dofiHeartCm = receptor === 'table' ? 14 : (state.region === 'thorax_lat' ? (isLatRotGeo ? 14 : 6) : 4);
    const sodCm = Math.max(20, sid - dofiCm);      // distância foco-objeto média (DFoOb = DFoFi - DOFi)
    const magFactor = sid / sodCm;                 // M = DFoFi / (DFoFi - DOFi)
    const magPct = (magFactor - 1) * 100;          // ampliação percentual anatômica média
    const magHeart = sid / Math.max(20, sid - dofiHeartCm);
    const magHeartPct = (magHeart - 1) * 100;

    const refAngle = receptor === 'wall' ? 90 : 0;
    const deltaRad = degToRad(clamp(tubeAngle - refAngle, -75, 75));
    const rcOffsetCm = (tubePos - buckyPos) + sid * Math.tan(deltaRad);
    const elongation = (1 / Math.max(0.32, Math.cos(deltaRad))) * (1 + 0.25 * Math.abs(Math.tan(deltaRad)));

    setText('invSqOut', `${invSqPct.toFixed(1).replace('.', ',')}%`);
    setWidth('barInvSq', `${clamp(invSqPct, 5, 100)}%`);

    setText('magOut', `${magFactor.toFixed(2).replace('.', ',')}× (+${magPct.toFixed(1).replace('.', ',')}%)`);
    const magBarW = clamp(((magPct - 5) / 16) * 100, 10, 100);
    setWidth('barMag', `${magBarW}%`);

    const recName = receptor === 'wall' ? 'Bucky Mural (90°)' : 'Mesa Bucky (0°)';
    setHtml('geoDesc', `Região: <b>${regShort} (${buckyPos >= 0 ? '+' : ''}${buckyPos} cm)</b> · Colimação: <b>${colX}×${colZ} cm (${Math.round(areaFrac * 100)}% área)</b> · Receptor: <b>${recName}</b>.<br>` +
      `DOFi Cardíaca: <b style="color:${receptor === 'table' || isLatRotGeo || sid < 165 ? 'var(--amber)' : 'var(--green)'}">${dofiHeartCm} cm</b> (Magnif. Coração: <b>${magHeart.toFixed(2).replace('.', ',')}× · +${magHeartPct.toFixed(1).replace('.', ',')}%</b>) · ` +
      `Offset RC: <b style="color:${Math.abs(rcOffsetCm) > 4.5 ? 'var(--amber)' : 'var(--green)'}">${rcOffsetCm >= 0 ? '+' : ''}${rcOffsetCm.toFixed(1).replace('.', ',')} cm</b> · ` +
      `Alongamento: <b style="color:var(--cyan)">${elongation.toFixed(2).replace('.', ',')}× (+${Math.round((elongation - 1) * 100)}%)</b>.`);
  }

    return {
      imgCanvas,
      updateSpectrum,
      sampleEnergy,
      meanEnergy,
      materialAt: (x, y, z) => materialAt(x, y, z, engine3d),
      updatePreviewRadiograph,
      updatePhysicsReport,
    };
  }

  global.RadLabPhysics = {
    SCENE_CM_PER_UNIT,
    TUBE_SCALE,
    ANODE_X,
    ANODE_R,
    ANODE_BEVEL,
    TRACK_R,
    FS_LOCAL_X,
    DET_Y,
    SID_TABLE_UNITS,
    SID_WALL_UNITS,
    WALL_GRID_X,
    WALL_DET_X,
    TUBE_Y,
    PATIENT,
    BONE,
    GRID_Y,
    DET_HALF,
    TABLE_LEN_UNITS,
    FLOOR_Y,
    FOOT_PLAT_Y,
    PAT_STAND_CY,
    CEIL_Y,
    UNIT_CM,
    HEAT_CAP,
    GRID_ACCEPT,
    PHOTON_SPEED,
    IMG,
    CUT_START,
    CUT_LEN,
    FILTER_LOCAL_DIST,
    EI_TARGET,
    MA_STATIONS,
    REGION_DEFS,
    SCENARIO_INFO,
    PATHOLOGY_INFO,
    EDU_TOPICS,
    clamp,
    rand,
    fmt,
    degToRad,
    gauss,
    heel,
    normalizeScenario,
    normalizePathology,
    resetStats,
    getMa,
    createInitialState,
    muAt,
    isBone,
    materialAt,
    computeSpectrum,
    computeRawSpectrum,
    blurPreviewBuffer,
    computeThoraxLatPixel,
    createPhysicsRuntime,
  };
})(window);
