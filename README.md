# EnduroGame

Jogo de corrida estilo **Enduro** (Atari 2600): estrada pseudo-3D com curvas,
ladeiras, névoa, tráfego, dias e paletas de cor (dia / entardecer / noite).
Roda no **navegador**, no **Electron** (desktop) e no **Android** via
[Capacitor](https://capacitorjs.com).

![Menu](screenshots/menu.png)

## Jogando

![Gameplay](screenshots/gameplay.png)

- A cada dia você precisa **ultrapassar N carros** (aumenta a cada dia).
- Bater em um carro = perda grande de velocidade (tela pisca em vermelho).
- Fora da pista = desaceleração e tremida.
- Passou todos os carros do dia → próximo dia, com bônus de pontos.

### Controles

| Teclado | Touch (celular) |
|---|---|
| `←` `→` ou `A` `D` — dirige | `◀` `▶` |
| `↑` ou `W` — acelera | `▲` (verde) |
| `↓` ou `S` — freia | `▼` (vermelho) |
| `P` — pausa | botão `II` |
| `Enter` — começa | botão `▶ JOGAR` |

![No celular](screenshots/mobile.png)

## Rodando

```bash
# web (navegador)
npm run web        # http://localhost:8901

# desktop (Electron)
npm start

# android (emulador ou aparelho)
source android-env.sh
npm run sync
cd android && ./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

APK de debug pronto em `android/app/build/outputs/apk/debug/app-debug.apk`
(`com.enduro.game`, nome `EnduroGame`, ícone e splash próprios em `assets/`).

## Estrutura

- `www/` — o jogo (Canvas + JS + WebAudio, sem dependências): `index.html` + `game.js`
- `game.js` / `index.html` (raiz) — versão original desktop (Electron)
- `main.js` — processo principal do Electron (janela 960x720)
- `android/` — projeto nativo gerado pelo Capacitor (`webDir: www`)
- `assets/` — `icon.png` + `splash.png` (gerados em `tools/make-assets.py`)
- `capacitor.config.json` — `appId: com.enduro.game`, `appName: EnduroGame`

## Modos de teste

```bash
npx electron . --autoplay      # piloto automático (dirige e desvia sozinho)
npx electron . --crashtest     # piloto automático que bate de propósito
```
