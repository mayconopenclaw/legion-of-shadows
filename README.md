# LEGION OF SHADOWS — Ato I: Cripta do Abismo

FPS de fantasia sombria em **um único arquivo HTML** (raycasting 2.5D em Canvas 2D, Web Audio API, sem
bibliotecas, sem rede). O jogador enfrenta criaturas na Cripta do Abismo, extrai as sombras dos
inimigos caídos e comanda uma legião que cresce a cada abate — até encarar o **Colosso do Abismo**.

Arquivo entregue: `dist/legion-of-shadows.html` (idêntico a `entrega/index.html`; última versão numerada `dist/legion-of-shadows-v17.html`).

## Como jogar

| Ação | Controle |
|---|---|
| Mover | W A S D / setas |
| Correr | SHIFT |
| Mirar | Mouse (clique para capturar o cursor) |
| Disparar | Clique esquerdo |
| Mira precisa (ADS) | Clique direito |
| Recarregar | R |
| Extrair sombra | E (perto de um corpo com brilho azul) |
| Comando da legião | F (SEGUIR → ATACAR → REAGRUPAR) |
| Pausar | ESC |

## Desktop e mobile

O mesmo arquivo roda em desktop (mouse + teclado, pointer lock) e em celular/tablet (toque):

| Ação | Toque |
|---|---|
| Mover | joystick virtual (zona inferior esquerda, origem dinâmica; inclinar tudo = correr) |
| Mirar | arrastar na zona direita da tela |
| Atirar | botão vermelho grande (segurar = tiro contínuo) |
| Recarregar / Mira / Comando / Extrair | botões `⟳`, `◎`, `F`, `E` |
| Pausar | botão `❚❚` no canto superior esquerdo |

- **Detecção automática** (`pointer: coarse` ou tela sensível ao toque < 820 px): liga HUD de toque, esconde
  as dicas de teclado, desativa pointer lock/eventos de mouse e aplica a qualidade inicial "Baixa".
- **Layout responsivo**: HUD compacto em paisagem (844×390 e menores), faixas de segurança
  (`env(safe-area-inset-*)`) para notch/home bar, botões sem sobreposição (verificado por teste), dica de
  "vire o aparelho" em retrato, retrato jogável com buffer de aspecto correto (sem esticamento) e arma
  redimensionada.
- **Renderização adaptativa**: altura interna 240/320/400 (Baixa/Média/Alta) × fator automático
  (`perfScale`) que cai até 0,60 no toque / 0,78 no desktop quando o FPS fica abaixo de 34/32 e volta a
  subir acima de 52/55. `setQuality` também reduz poeira (220→80) e partículas (×0,62) em baixa resolução.
- **Custo por quadro no toque**: DPR do canvas limitado a 1, bloom "cheap" (sem `filter: blur`),
  `imageSmoothingQuality` baixo, glows em sprites pré-renderizados (cache) em vez de gradientes por quadro,
  `desynchronized` no contexto 2D.
- **Áudio** só inicializa no primeiro gesto (política de autoplay do iOS/Android); `gesturestart`/duplo
  toque/contextmenu bloqueados para não dar zoom nem abrir menu.

## Renderização (v32+)

- **WebGL** para a cena 3D: paredes/piso/teto em malha texturizada, iluminação por ponto de luz por pixel
  (tochas, braseiros, cristais, clarão do disparo), névoa exponencial; sprites animados como billboards
  em GL. O passe 2D (bloom, glows, arcos de corte, decalques, arma, HUD) continua por cima.
- **Fallback** automático para o raycasting por software (`LS.R._swFrame`) se WebGL não estiver disponível
  (ou com `?nogl` na URL).
- **Animação dos inimigos (procedural, dirigida por deslocamento real)**: ciclo de passo com fase por
  distância percorrida (balanço, shear das pernas, inclinação), espelhamento conforme o lado em que o
  jogador está, antecipação e investida no golpe com arco de corte, reação de dor/recuo ao ser atingido,
  queda ao morrer (rotação até deitar) + poça de sangue, nascimento erguendo-se de uma fenda de sombra.
  Sombras aliadas usam o mesmo sistema.
- **Cenário**: texturas procedurais 128px com bisel/AO, tochas com chama animada e braseiros com luz
  quente, névoa volumétrica em sprites, poeira em suspensão, decalques de sangue persistentes.

## Sistemas

- **Extração de sombras** — corpos ficam 26 s no cenário; pressionar **E** inicia um canal de 0,8 s que
  custa energia sombria (Soldado 20 · Arqueiro 25 · Guerreiro 35 · Elite 45) e transforma o corpo em
  uma sombra aliada. Limite inicial de 3 sombras simultâneas. O chefe não pode ser ressuscitado.
- **Legião** — cada sombra mantém a classe original: Soldado, Arqueiro, Guerreiro, Elite. Elas seguem em
  formação, detectam hostis, atacam sozinhas, defendem o jogador quando ele é ferido e podem cair em
  combate. Em **ATACAR** priorizam o alvo próximo da mira; em **REAGRUPAR** voltam para perto do jogador.
- **Inimigos** — Soldado Sombrio (corpo a corpo), Arqueiro das Trevas (projéteis, mantém distância),
  Criatura Pesada (golpe em área telegrafado), Cavaleiro Elite (rápido e resistente).
- **Chefe — Colosso do Abismo** — 3000 PV, três fases (bruto → Fúria → Desespero) com golpes
  telegrafados por círculos no chão, investida, orbes teleguiados, erupções e invocações.
- **Progressão** — 6 etapas: contato → primeira extração → legião de 3 → Criatura Pesada → Cavaleiro
  Elite → chefe, terminando em vitória com estatísticas (abates, sombras, precisão, dano, tempo).
- **HUD** — vitalidade e energia (inferior esquerdo), munição e arma (inferior direito), mira dinâmica,
  objetivo (superior), legião e comando (superior direito), nome/classe/vida do alvo sob a mira,
  barra do chefe com marcadores de fase, prompt de extração com progresso.
- **Telas** — menu inicial (arte-chave gerada), como jogar, configurações (sensibilidade, volume,
  qualidade de render, tremor), pausa, derrota e vitória. Preferências e recorde em `localStorage`.

## Arquitetura

```
src/00_head.html   shell + HUD/menus (placeholders {{CSS}} {{JS}} {{ASSETS_JS}})
src/style.css      HUD e telas
src/01_assets.js   decodificação das imagens embutidas, recorte, tingimento "sombra"
src/02_render.js   renderizador: piso/teto por cast, paredes DDA, billboards, bloom, arma, FX
src/03_world.js    mapa, colisão, LOS, entidades, combate, extração, snapshot
src/04_ai.js       IA de inimigos/sombras, chefe, projéteis, diretor de etapas, frame state
src/05_audio.js    SFX e ambiente sintetizados (WebAudio, sem samples)
src/06_ui.js       HUD, toasts, banners, estatísticas
src/07_main.js     estados, input, loop, persistência, hooks LS_TEST
build.py           concatena e inlines tudo em dist/legion-of-shadows-*.html
tools/             geração de sprites (SDXL Animagine XL 4.0 local), recorte rembg+chroma, empacotamento
tests/             play.js (fumaça) e flow.js (progressão completa + telas)
```

Restrições verificadas no build: nenhuma URL `http`, nenhum `<script src>`/`<link href>`, nenhum
placeholder restante, tudo executável de `file://`.

## Arte

Sprites dos personagens gerados localmente com **Animagine XL 4.0** (SDXL) no RTX 3070
(`tools/gen_sprites.py`: 768×1152, 28 passos, CFG 5.5), recortados em `tools/cutout2.py`
(máscara u2net + chroma key + despill) e embutidos como WebP base64 (`tools/pack_assets.py`).
Versões sombria/aliada são derivadas em runtime (rim glow ciano, corpo índigo). A arma em primeira
pessoa e o fundo do menu usam a mesma linha visual.

## Testes

```bash
python3 build.py vN
NODE_PATH=~/.hermes/node/lib/node_modules node tests/play.js   dist/legion-of-shadows-vN.html vN
NODE_PATH=~/.hermes/node/lib/node_modules node tests/flow.js   dist/legion-of-shadows-vN.html flowN
NODE_PATH=~/.hermes/node/lib/node_modules node tests/mobile.js dist/legion-of-shadows-vN.html mobN
NODE_PATH=~/.hermes/node/lib/node_modules node tests/shots.js  dist/legion-of-shadows-vN.html galN
```

`mobile.js` emula celulares (844×390 paisagem e 390×844 retrato, `hasTouch`): joystick analógico move o
personagem, arrasto gira a câmera, segurar o botão de tiro dispara continuamente, recarregar/mira/comando/
extrair/pausar funcionam por toque, alvos de toque não se sobrepõem nem saem da tela, sem overflow de
scroll, e o desktop continua com bloom completo/qualidade média.

`flow.js` cobre: etapas 0→5, extração (custo e tempo), legião de 3, chefe nas 3 fases, vitória,
derrota, pausa — além de erros de console (esperado: 0).

Resultado atual: `flow.js` 17/17, `mobile.js` 30/30, `play.js` sem erros de console.
