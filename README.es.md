<div align="center">

<img src="docs/assets/logo.svg" width="88" height="88" alt="Logo de Wishbench">

# Wishbench

**Trae una idea y algo de cuota. Tus agentes construyen el espacio de trabajo que quieres.**<br>
**Trae tus agentes. Conserva tus datos. Revisa cada cambio.**<br>
Wishbench es un espacio de trabajo web autoalojado para Claude Code, Codex, Antigravity y cualquier API de LLM (Anthropic, compatible con OpenAI, Ollama). Tus notas, artículos y borradores son archivos Markdown normales en tu propia máquina; los agentes los leen y los editan, y tú puedes revisar y deshacer cada cambio que hagan. Úsalo como cuaderno de investigación y biblioteca de artículos, como espacio común para tus agentes de programación o como mesa de redacción. Funciona como un solo proceso de Node.js, sin paso de compilación y sin cuenta en la nube.

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![CI](https://github.com/maihathm/wishbench/actions/workflows/ci.yml/badge.svg)](https://github.com/maihathm/wishbench/actions/workflows/ci.yml)
[![Node 22](https://img.shields.io/badge/node-22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/docker-compose-2496ED?logo=docker&logoColor=white)](docker/README.md)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)](CONTRIBUTING.md)
[![Status: experimental](https://img.shields.io/badge/status-experimental-orange)](#disclaimer)
[![Security audit: pending](https://img.shields.io/badge/security%20audit-pending-lightgrey)](docs/security.md)
[![GitHub stars](https://img.shields.io/github/stars/maihathm/wishbench?style=social)](https://github.com/maihathm/wishbench/stargazers)

[English](README.md) | [Tiếng Việt](README.vi.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | **Español**

</div>

<a id="disclaimer"></a>

> [!WARNING]
> **Software experimental.** Wishbench se desarrolla con asistencia de IA, bajo dirección y revisión humanas. **Todavía no ha pasado una auditoría de seguridad independiente.**
> Los límites de herramientas de los agentes y los guard hooks no son un sandbox real: las CLI de agentes se ejecutan con los permisos de tu usuario del sistema operativo. Wishbench maneja archivos sensibles (`.credentials.json` de Claude, `auth.json` de Codex, claves de API, hosts GPU por SSH), así que ejecútalo en una máquina que controles y lee primero [SECURITY](docs/security.md).
> Se ofrece **TAL CUAL (AS IS)**, sin garantía de ningún tipo, sin responsabilidad y sin compromiso de soporte.
> Eres responsable de tus datos, de tus costes de API y de las acciones de los agentes que conectes.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/es/overview-dark.webp">
    <img src="docs/screenshots/es/overview-light.webp" alt="Resumen de Wishbench con un borrador para el agente, una pregunta de investigación y tareas pendientes de revisión" width="900">
  </picture>
  <br><sub>Página de resumen con datos de demostración. La interfaz está en English, Tiếng Việt, 简体中文, 日本語, 한국어 y Español.</sub>
</p>

## Tres flujos de trabajo principales

**Investigación.** Los agentes leen tus artículos y notas, añaden entradas con fecha a `notes.md` y guardan los resultados como archivos normales en el espacio de trabajo. Un pipeline en otro servidor envía su estado, ideas y documentos a `research/<nombre>/`; el Hub lo muestra como un panel, y `mynas context` / `mynas rejected` dan a los agentes un resumen del pipeline, incluidas las ideas que ya fracasaron, antes de que propongan otras.

**Espacio de trabajo para agentes.** Claude Code, Codex, Antigravity y los modelos por API trabajan en un mismo espacio con las mismas reglas. Un chat se puede traspasar a otro agente o cuenta, por ejemplo cuando una se queda sin cuota. Cada ejecución queda en instantáneas; revisas el diff y deshaces un archivo o la ejecución entera.

**Cómputo remoto.** La página de GPU muestra las GPU locales y las de hosts SSH: uso, VRAM libre y trabajos en marcha (usuario, PID, tiempo de ejecución), solo lectura. Los pipelines de entrenamiento devuelven sus resultados al espacio de trabajo por HTTPS (ingesta) o rsync, y recogen por la misma vía tus respuestas a sus preguntas.

## ¿Por qué Wishbench?

- **Los archivos son la base de datos.** Notas, artículos, memoria y resultados son Markdown, YAML, JSON y PDF en una carpeta. `git`, `rsync`, `grep` y tu editor siguen funcionando. Sin servidor de base de datos.
- **Usa cualquier agente.** Las CLI de Claude Code, Codex y Antigravity, o cualquier modelo por API (Anthropic, OpenAI, OpenRouter, Ollama, LM Studio, vLLM…), trabajan sobre los mismos archivos con las mismas reglas (`CLAUDE.md` / `AGENTS.md`). Al cambiar de agente no se pierde nada.
- **Revisa y luego conserva.** Cada ejecución de un agente tiene una instantánea de antes y después. Ves un diff por archivo y deshaces un archivo o la ejecución completa.
- **Los agentes proponen, tú apruebas.** Lo que perdura (memoria, plugins) va a carpetas `_proposed/`; lo apruebas en la interfaz web. Los registros de aprobación viven fuera del espacio de trabajo, donde los agentes no pueden escribir.
- **Funciona en tu máquina.** Un proceso de Node.js, sin paso de compilación, sin cuenta en la nube. Accede por Tailscale o por tu propio proxy inverso.

## ¿Para quién es?

| Eres… | Obtienes… |
|---|---|
| **Estudiante o investigador** | Una biblioteca de artículos (una carpeta por artículo, notas por página, fotos del cuaderno, PDF), un panel para un pipeline de experimentos remoto y agentes que leen tus notas antes de responder. |
| **Desarrollador** | Un tablero de tareas de agentes con diffs antes/después y deshacer por archivo, la CLI `mynas`, un servidor MCP de una sola herramienta, plugins en sandbox y un código sin paso de compilación. |
| **Escritor o blogger** | Borradores en `blog/_drafts/` y notas en Markdown simple, con agentes que ayudan a redactar y editar pero nunca publican nada. Opcional: un resumen diario de IA (10 artículos, repositorios y noticias, resumidos en vietnamita e inglés) que el Hub revisa y publica en tu sitio de GitHub Pages. |
| **Homelab / autoalojamiento** | Docker Compose, unidades systemd, recetas de Tailscale Serve/Funnel, una página de GPU para hosts locales y SSH, y un registro de cuota para tus suscripciones de agentes. |
| **Equipo pequeño** | Inicio de sesión con contraseña y roles de propietario (owner) y miembro (member), un espacio compartido y enlaces con token, contraseña y caducidad para personas externas. |

## Funciones

<table>
<tr>
<td width="50%" valign="top">

**Biblioteca de artículos y notas**<br>
Una carpeta por artículo (`meta.yaml`, `notes.md`, `paper.pdf`, `photos/`). Filtra por estado, etiqueta o texto; notas por página; progreso de lectura; favoritos.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/es/library-dark.webp"><img src="docs/screenshots/es/library-light.webp" alt="Biblioteca con una cita BibTeX lista para importar"></picture>
</td>
<td width="50%" valign="top">

**Chat con cualquier agente**<br>
Agentes CLI y modelos por API en un mismo chat. Las sesiones se reanudan, siguen funcionando si el navegador se desconecta y se pueden **traspasar** a otro agente o cuenta cuando uno se queda sin cuota.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/es/chat-dark.webp"><img src="docs/screenshots/es/chat-light.webp" alt="Chat terminado sobre S4 y Mamba con el uso de tokens y el coste estimado"></picture>
</td>
</tr>
<tr>
<td valign="top">

**Tablero de tareas con diff y deshacer**<br>
Cada ejecución se guarda en un repositorio git oculto fuera del espacio de trabajo. Revisa el diff, deshaz un archivo o toda la ejecución; deshacer se niega a sobrescribir tus ediciones posteriores.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/es/task-diff-dark.webp"><img src="docs/screenshots/es/task-diff-light.webp" alt="Cambios de una tarea que añade una comparación a 4K al plan de lectura"></picture>
</td>
<td valign="top">

**Panel del pipeline de investigación**<br>
Un pipeline remoto (p. ej. en un servidor con GPU) envía `status.json`, `papers.json` y documentos; el Hub muestra carriles, ideas, gráficos y preguntas que puedes responder. Ver [RESEARCH-SYNC](research-hub/RESEARCH-SYNC.md).

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/es/research-dark.webp"><img src="docs/screenshots/es/research-light.webp" alt="Panel de investigación"></picture>
</td>
</tr>
<tr>
<td valign="top">

**Archivos, editor e historial**<br>
Explora, sube, renombra y edita Markdown con vista previa. Se conservan versiones anteriores, se detectan escrituras en conflicto y no se borra nada: lo descartado va a `.trash/`.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/es/files-dark.webp"><img src="docs/screenshots/es/files-light.webp" alt="Plan de lectura en el editor Markdown con vista previa en paralelo"></picture>
</td>
<td valign="top">

**Memoria compartida**<br>
`memory/MEMORY.md` es un índice aprobado que todos los agentes leen al empezar una sesión. Los agentes solo proponen en `memory/_proposed/`.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/es/memory-dark.webp"><img src="docs/screenshots/es/memory-light.webp" alt="Memoria"></picture>
</td>
</tr>
<tr>
<td valign="top">

**Página de GPU y registro de cuota**<br>
GPU locales y hosts SSH: GPU libres, VRAM, trabajos en curso (solo lectura, comandos fijos). La cuota de los agentes se muestra como lo que queda: tokens de Claude Code por ventana de 5 horas (y % restante mediante su línea de estado), % restante de Codex en las ventanas de 5 horas y semanal, y Antigravity a partir de `agy usage`.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/es/gpu-dark.webp"><img src="docs/screenshots/es/gpu-light.webp" alt="Página de GPU"></picture>
</td>
<td valign="top">

**Plugins con revisión y sandbox**<br>
Los agentes escriben plugins en `plugins/_proposed/`; tú lees el código y los permisos y apruebas. El código de servidor corre en un proceso hijo de Node con `--permission` y la interfaz en un iframe en sandbox. [Guía](docs/PLUGINS.md).

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/es/plugins-dark.webp"><img src="docs/screenshots/es/plugins-light.webp" alt="Revisión del plugin de la cola de lectura con el permiso solicitado, los archivos fuente y la huella SHA-256"></picture>
</td>
</tr>
<tr>
<td valign="top">

**Conecta cualquier agente o API**<br>
Mira qué CLI están instaladas y con sesión iniciada, añade cuentas extra de Claude y Codex (`claude setup-token`, o arrastra varios archivos de credenciales a la vez) y proveedores de API (Anthropic, cualquier endpoint compatible con OpenAI). Elige el modelo en cada chat. Las claves se quedan en el servidor.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/es/connections-dark.webp"><img src="docs/screenshots/es/connections-light.webp" alt="Conexiones con el consumo de tokens y el coste estimado de dos ejecuciones finalizadas"></picture>
</td>
<td valign="top">

**Inicio de sesión y roles**<br>
Login con contraseña, código de configuración de un solo uso para el primer propietario, roles propietario/miembro y límite de intentos. O usa la identidad de Tailscale.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/es/login-dark.webp"><img src="docs/screenshots/es/login-light.webp" alt="Login"></picture>
</td>
</tr>
</table>

<details>
<summary><b>Más funciones</b></summary>

- **Página de Conexiones**: muestra qué CLI de agentes están instaladas, su versión y si tienen sesión iniciada; añade cuentas extra de Claude (`claude setup-token` o `.credentials.json`) y de Codex (`auth.json`, cada una con su propio `CODEX_HOME`), con importación en bloque y una guía paso a paso; añade proveedores de API (Anthropic, cualquier endpoint compatible con OpenAI). Las claves se quedan en el servidor.
- **Selector de modelo**: elige el modelo (y el esfuerzo, si la CLI lo admite) por chat, por tarea y por traspaso; se muestra en cada respuesta y en las tarjetas de tareas.
- **Apariencia**: tema, color de acento, densidad y fondo por usuario (degradados predefinidos o tu propia imagen, con oscurecido y desenfoque para que el texto siga legible).
- **Agente de API integrado**: para modelos por API, el Hub ejecuta su propio bucle de agente con cinco herramientas (`list_dir`, `read_file`, `search`, `write_file`, `append_log`). Solo escribe en `notes/`, `blog/`, `cv/`, `inbox/`, `shares/`, `views/` y `papers/<slug>/` (en las notas de artículos solo se puede añadir al final). Sin shell, sin red. Mismas instantáneas, deshacer y revisión que los agentes CLI.
- **Inicio de sesión**: contraseña con roles propietario/miembro y un código de configuración de un solo uso, o identidad de Tailscale. Ver [Seguridad](#security-model).
- **Servicio de compartir**: la única parte expuesta a internet. Enlaces con token a artefactos de `shares/` o a archivos del espacio de trabajo, con contraseña, caducidad, límite de visitas, revocación y enlaces editables con historial de versiones y diff.
- **Servicio de ingesta**: un endpoint HTTPS (autenticación Basic, contraseñas con hash scrypt) que permite a un servidor de pipeline escribir un conjunto fijo de archivos en `research/<nombre>/` y recoger tus comentarios.
- **CLI `mynas` y MCP de una herramienta**: búsqueda que ignora las tildes, artículos, notas, contexto del pipeline, ideas descartadas, propuestas de memoria, plugins, uso, GPU. El servidor MCP expone una sola herramienta que llama a la CLI, para agentes sin shell. La herramienta de línea de comandos se llama `mynas` (su nombre histórico); `wishbench` es un alias del mismo comando.
- **Paleta de comandos** (Ctrl+K), registro de actividad, bandeja de "pendientes", diseño para móvil.

<p>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/es/palette-dark.webp"><img src="docs/screenshots/es/palette-light.webp" alt="Paleta de comandos" width="49%"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/es/shares-dark.webp"><img src="docs/screenshots/es/shares-light.webp" alt="Enlaces compartidos" width="49%"></picture>
</p>
<p align="center">
<img src="docs/screenshots/es/phone-overview.webp" alt="Resumen en el móvil con el campo de consulta al agente y las revisiones pendientes" width="200">&nbsp;&nbsp;
<img src="docs/screenshots/es/phone-paper.webp" alt="Artículo de Mamba en un móvil en modo oscuro, con el progreso en la página 14 de 36 y una nota sobre la latencia del escaneo" width="200">
</p>

</details>

## Cómo funciona

```mermaid
flowchart LR
  U["Navegador / móvil"] -->|"HTTPS vía Tailscale Serve<br/>o tu proxy inverso"| H["Wishbench<br/>(Node.js, :8787)"]
  H <-->|lee / escribe| W[("Espacio de trabajo<br/>Markdown · YAML · JSON · PDF")]
  H -->|lanza| C["Agentes CLI<br/>Claude Code · Codex · Antigravity"]
  H -->|HTTPS| A["Modelos por API<br/>Anthropic · compatible con OpenAI · Ollama"]
  C <-->|mismos archivos, mismas reglas| W
  H -->|antes / después| S[("Repositorio de instantáneas<br/>~/.config/mynas-hub/shadow.git")]
  H -->|crea enlaces| SH["Servicio de compartir (:8788)"]
  SH -->|solo lectura| W
  V["Visitantes"] -->|enlaces con token| SH
  P["Pipeline opcional<br/>(servidor GPU)"] -->|"ingesta (:8789) o rsync"| W
  M["CLI mynas / MCP"] <--> W
```

El Hub nunca se adueña de tus datos: lee y escribe los mismos archivos que editáis tú y los agentes. Las reglas del espacio de trabajo están en [`examples/workspace/CLAUDE.md`](examples/workspace/CLAUDE.md); cópialas y adáptalas. Detalles de arquitectura: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Inicio rápido

> [!IMPORTANT]
> **Dale a Wishbench su propia máquina.** Los agentes ejecutan comandos con el usuario que ejecuta Wishbench. Instálalo en algo que uses solo para esto: un PC libre, una VM, un VPS o el contenedor Docker de abajo. No lo instales en un portátil con tus claves SSH, tu gestor de contraseñas o carteras de criptomonedas.
> En un VPS, deja el Hub en `127.0.0.1` y accede por Tailscale o un proxy inverso HTTPS con inicio de sesión por contraseña. Nunca abras el puerto 8787 a internet.

**En una línea** (Linux; usa Docker si está disponible y, si no, Node.js 22 con servicios de usuario de systemd; vuelve a ejecutarlo para actualizar):

```bash
curl -fsSL https://raw.githubusercontent.com/maihathm/wishbench/main/install.sh | bash
```

**Windows** (PowerShell; necesita `git` y Node.js 22, o Docker Desktop):

```powershell
irm https://raw.githubusercontent.com/maihathm/wishbench/main/install.ps1 | iex
```

Con `-Docker` usa Docker; si no, ejecuta el Hub y el servicio de compartir como procesos Node ocultos que arrancan al iniciar sesión (un `Wishbench.cmd` en la carpeta Inicio; `-NoAutostart` lo omite). Otras opciones: `-Dir`, `-Port`, `-NoStart` (descarga [`install.ps1`](install.ps1) y ejecuta `./install.ps1 -Docker`).

Crea el espacio de trabajo en `~/wishbench`, pone el código en `~/wishbench/apps`, arranca el Hub en `http://127.0.0.1:8787` y muestra el código de configuración de un solo uso para el primer inicio de sesión. Las opciones van tras `bash -s --`: `--docker`, `--native`, `--dir DIR`, `--port N`, `--no-start`. Nunca usa sudo ni abre puertos fuera de 127.0.0.1; para leerlo antes, descarga [`install.sh`](install.sh) y ejecuta `bash install.sh`. Los mismos pasos a mano:

**Docker (recomendado).** La opción más aislada: los agentes solo ven el espacio de trabajo montado y el home propio del contenedor. La imagen incluye Claude Code y Codex. Inicia sesión con `docker compose exec -it research-hub claude` / `codex login --device-auth`, o desde la página **Conexiones** (un token de `claude setup-token`, un `auth.json` de Codex). Detalles, GPU y límites: [docker/README.md](docker/README.md).

```bash
git clone https://github.com/maihathm/wishbench
cd wishbench
cp -r examples/workspace ~/wishbench
mkdir -p ~/wishbench/apps ~/.config/mynas-hub ~/.config/mynas-ingest ~/.config/mynas-docker/claude ~/.config/mynas-docker/codex
MYNAS_WORKSPACE=~/wishbench docker compose -f docker/compose.yaml up -d --build   # http://127.0.0.1:8787
docker compose -f docker/compose.yaml logs research-hub | grep -A1 "setup code"  # código de un solo uso para el primer inicio de sesión
```

**Manual** (para Antigravity, GPU locales sin NVIDIA Container Toolkit o para desarrollar Wishbench; Linux, Node.js 22, `git`):

```bash
cp -r examples/workspace ~/wishbench
git clone https://github.com/maihathm/wishbench ~/wishbench/apps      # el código espera estar en <espacio>/apps
cd ~/wishbench/apps/research-hub && npm ci --omit=dev
HUB_ROOT=~/wishbench node server.js                                # http://127.0.0.1:8787
```

Opcional: `pdftotext` (poppler-utils), `nvidia-smi`, Tailscale y las CLI de agentes que quieras (`claude`, `codex`, `agy`), instaladas y con sesión iniciada en el host.

<details>
<summary><b>Unidades systemd, Tailscale, servicio de compartir, CLI en el PATH</b></summary>

```bash
HUB_ROOT=~/wishbench node ~/wishbench/apps/share-service/server.js     # :8788, enlaces compartidos
HUB_ROOT=~/wishbench node ~/wishbench/apps/ingest/server.js            # :8789, solo si usas un pipeline
ln -s ~/wishbench/apps/research-hub/bin/mynas.mjs ~/.local/bin/mynas
ln -s ~/wishbench/apps/research-hub/bin/mynas.mjs ~/.local/bin/wishbench   # opcional: alias
```

`~/.config/systemd/user/research-hub.service`:

```ini
[Unit]
Description=Wishbench
After=network-online.target

[Service]
WorkingDirectory=%h/wishbench/apps/research-hub
ExecStart=/usr/bin/node server.js
Environment=HUB_ROOT=%h/wishbench
Environment=HUB_OWNER_NAME=Alex
Restart=on-failure

[Install]
WantedBy=default.target
```

Crea `share-service.service` y `mynas-ingest.service` de la misma forma y luego:

```bash
systemctl --user daemon-reload && systemctl --user enable --now research-hub share-service mynas-ingest
loginctl enable-linger $USER
tailscale serve --bg 8787                                   # Hub: solo dentro de tu tailnet
tailscale funnel --bg --https=10000 http://127.0.0.1:8788   # enlaces compartidos: públicos
```

Nunca pongas el propio Hub en un Funnel público ni en un puerto público. Guía paso a paso (en inglés): [`docs/getting-started.md`](docs/getting-started.md).

</details>

### Primer arranque: iniciar sesión

1. Arranca el Hub y ábrelo. Mientras no haya propietario, el registro del servidor imprime un **código de configuración de un solo uso** (8 caracteres).
2. Introduce el código, un nombre de usuario y una contraseña (8 caracteres o más). Así se crea el **propietario**. (Sin navegador: `node apps/tools/hub-user.mjs add <nombre> --owner`.)
3. Añade **miembros** desde el Hub o con `node apps/tools/hub-user.mjs add|passwd|remove|list`. Los miembros pueden usar la biblioteca, los chats, los agentes y los archivos; solo los propietarios gestionan usuarios, conexiones y el modo DEV, aprueban memoria y plugins y crean enlaces para compartir.

Las contraseñas se guardan con hash scrypt; de los tokens de sesión solo se guarda su SHA-256; los intentos fallidos tienen límite. Por defecto es `HUB_AUTH=password`; si defines `HUB_OWNER` (y no `HUB_AUTH`), el Hub usa el modo `tailscale` y confía en la cabecera de identidad de Tailscale Serve. `HUB_AUTH=none` es solo para desarrollo local.

## Conecta tus agentes

Abre la página **Conexiones** en el Hub. Todos pueden verla; solo los propietarios pueden cambiarla.

| Tipo | Cómo | Dónde quedan las credenciales |
|---|---|---|
| **Claude Code** | Instala `claude` e inicia sesión en el host. Cuentas extra: `claude setup-token` y añade el token en la página Conexiones, o sube un `.credentials.json` (o `node tools/agent-account.mjs import <archivo>`). | La configuración propia de la CLI (`~/.claude`); cuentas extra en `~/.config/mynas-hub/claude-accounts/<nombre>/` |
| **Codex** | Instala `codex` y ejecuta `codex login` en el host. Cuentas extra: sube en la página Conexiones un `auth.json` de `codex login`; cada una se ejecuta con su propio `CODEX_HOME`. | `~/.codex`; cuentas extra en `~/.config/mynas-hub/codex-accounts/<nombre>/` |
| **Antigravity** | Instala `agy` e inicia sesión desde una sesión de escritorio. El Hub solo lo ejecuta si su hook guardián `PreToolUse` deniega una lectura de prueba de `private/`. | Llavero del escritorio |
| **API de Anthropic** | Añade una clave de API en la página de Conexiones. | `~/.config/mynas-hub/secrets.json` (modo 600) |
| **Compatible con OpenAI** | Añade URL base, clave y modelo: OpenAI, OpenRouter, Ollama (`http://127.0.0.1:11434/v1`), LM Studio, vLLM… | el mismo archivo |

**Modelo de seguridad para agentes.** Las claves de API se quedan en el servidor y nunca se envían al navegador. Los agentes CLI se ejecutan con tu usuario y listas de herramientas restringidas (`--allowedTools`/`--disallowedTools` en Claude Code, un hook guardián en Antigravity, reglas del espacio en Codex): nada de `curl`/`wget`/`rm`/`sudo`/`git push`, nada de `private/` ni `.share/`, `research/` de solo lectura, descargas solo mediante `tools/fetch-file.mjs`, que bloquea direcciones privadas. Los modelos por API usan el agente integrado, con cinco herramientas de archivos y **sin shell**. Cada ejecución de ambos tipos tiene instantánea para poder deshacerla. Son barreras de protección, no un sandbox: ver [`docs/security.md`](docs/security.md).

## Configuración

Toda la configuración se hace con variables de entorno.

<details>
<summary><b>Variables de entorno</b></summary>

| Variable | Usada por | Significado | Por defecto |
|---|---|---|---|
| `HUB_ROOT` | hub, share, ingest, `mynas` | Directorio del espacio de trabajo | carpeta padre de `apps/` |
| `HOST`, `PORT` | hub, share, ingest | Dirección y puerto de escucha | `127.0.0.1`; `8787` / `8788` / `8789` |
| `HUB_AUTH` | hub | `password`, `tailscale` o `none` (solo desarrollo) | `tailscale` si hay `HUB_OWNER`, si no `password` |
| `HUB_OWNER` | hub | Usuario de Tailscale permitido (`HUB_AUTH=tailscale`) | vacío |
| `HUB_OWNER_NAME` | hub | Nombre en el saludo y en el título de `memory/MEMORY.md` | vacío |
| `HUB_USERS`, `HUB_SESSIONS` | hub, `tools/hub-user.mjs` | Usuarios (hash scrypt) y sesiones (SHA-256 de los tokens) | `~/.config/mynas-hub/users.json`, `sessions.json` |
| `HUB_SECRETS` | hub | Claves de API de los proveedores (modo 600) | `~/.config/mynas-hub/secrets.json` |
| `HUB_HOSTS` | hub | Cabeceras `Host` adicionales permitidas, separadas por comas | vacío |
| `SHARE_BASE_URL` | hub | URL pública base del servicio de compartir | `http://127.0.0.1:8788` |
| `RESEARCH_WATCH_MS` | hub | Cada cuánto se revisa `research/` (ms) | `60000` |
| `CLAUDE_CONFIG_DIR` | hub, `mynas` | Directorio de configuración principal de Claude Code (registro de cuota) | `~/.claude` |
| `CLAUDE_ACCOUNTS_DIR` | hub, `mynas`, `tools/claude-account.mjs` | Cuentas extra de Claude | `~/.config/mynas-hub/claude-accounts` |
| `CODEX_HOME` | hub, `mynas` | Directorio de Codex (registro de cuota) | `~/.codex` |
| `CODEX_ACCOUNTS_DIR` | hub, `tools/agent-account.mjs` | Cuentas extra de Codex (un `CODEX_HOME` cada una) | `~/.config/mynas-hub/codex-accounts` |
| `HUB_MODE`, `HUB_MODE_FILE` | hub | Fija el modo en `user` o `dev`; si no, la elección del propietario en Ajustes se guarda en el archivo | sin definir (`user`); `~/.config/mynas-hub/mode.json` |
| `HUB_PREFS_DIR` | hub | Ajustes de apariencia e imágenes de fondo de cada usuario | `~/.config/mynas-hub/prefs` |
| `MEMORY_REGISTRY` | hub | Registro de memorias aprobadas | `~/.config/mynas-hub/memory-approved.json` |
| `PLUGIN_REGISTRY` | hub, `mynas` | Registro de plugins aprobados (hashes de archivos) | `~/.config/mynas-hub/plugins-approved.json` |
| `HUB_PLUGIN_MARKETS` | hub | Mercados de plugins (URL separadas por comas, `off` para desactivar). Se muestran el editor y la política de revisión de código del catálogo | `registry/plugins.json` de Wishbench |
| `PLUGIN_SOURCES` | hub | Origen de los plugins descargados del mercado (repo, commit) | `~/.config/mynas-hub/plugin-sources.json` |
| `SHADOW_GIT` | hub | Repositorio de instantáneas de ejecuciones de agentes | `~/.config/mynas-hub/shadow.git` |
| `GPU_HOSTS` | hub, `mynas` | Hosts GPU por SSH | `~/.config/mynas-hub/gpu-hosts.json` |
| `INGEST_USERS` | ingest | Cuentas de ingesta (hash scrypt) | `~/.config/mynas-ingest/users.json` |
| `MYNAS_AGENT` | `mynas`, MCP | Nombre que se escribe en `activity.log` | `agent` (`mcp` vía MCP) |
| `MYNAS_URL`, `MYNAS_NETRC` | `tools/research/*.sh` | URL de ingesta y netrc para el envío del pipeline | obligatorio, `~/.mynas-netrc` |
| `E2E_TMP`, `E2E_OUT`, `E2E_KEEP` | pruebas e2e | Carpeta temporal, carpeta de capturas, conservar datos temporales | carpeta temporal del SO |

</details>

<a id="security-model"></a>

## Modelo de seguridad

**Protegido:** el Hub escucha en `127.0.0.1` y exige iniciar sesión (contraseña o identidad de Tailscale); una comprobación de `Host` bloquea el DNS rebinding; toda escritura necesita la cabecera `x-hub: 1` (CSRF); se aplica una CSP estricta (`script-src 'self'`) a la interfaz y una CSP de sandbox a las vistas previas; `private/` y `.share/` nunca se sirven ni se entregan a los agentes; aprobaciones, instantáneas, usuarios, sesiones y claves de API viven en `~/.config/mynas-hub/`, fuera del espacio de trabajo; los plugins corren bajo el modelo de permisos de Node y un iframe en sandbox; crear enlaces para compartir es una acción del propietario.

**Modos.** **USER** (por defecto) es lo que describe este README: los agentes no pueden tocar el código de `apps/` ni ejecutar `git` o `node`. **DEV** es para quien desarrolla Wishbench: el propietario lo activa en **Ajustes → Modo del Hub** (con confirmación), y entonces Claude Code puede editar `apps/` y ejecutar `node`/`npm test`; Antigravity puede escribir en `apps/`. Los agentes nunca hacen commit ni push y no pueden acceder al repositorio público: el Hub quita las credenciales de git/GitHub de su entorno, bloquea `git commit`/`push` y `gh`, y los git hooks de `tools/git-hooks/` rechazan commits y pushes de agentes del Hub. Revisas los cambios y haces commit tú. `private/`, `.share/` y `site/` siguen bloqueados. Mientras está activo, aparece una insignia **DEV** junto al nombre de la app. `HUB_MODE=user|dev` fija el modo (útil en servidores compartidos). Ejecutar `node`/`npm` es ejecutar código arbitrario, así que usa DEV solo en una máquina que controles.

**No protegido:** los agentes CLI se ejecutan con tu usuario del sistema, así que las listas de herramientas y las reglas reducen el riesgo, pero no contienen a un agente comprometido o víctima de inyección de prompts. Node 22 no puede bloquear el acceso a red de los plugins. El código no ha pasado una auditoría de seguridad independiente.

**Modelo de amenazas en un párrafo:** Wishbench supone un propietario de confianza en una máquina que controla, unos pocos miembros de confianza, una internet no confiable que solo alcanza el servicio de compartir (y, opcionalmente, la ingesta) y agentes útiles pero falibles que pueden leer contenido hostil (páginas web, PDF, datos del pipeline). El objetivo es que un error de un agente sea visible y reversible, y que los desconocidos no lleguen a tu espacio de trabajo. Detalles y cómo informar de una vulnerabilidad: [`docs/security.md`](docs/security.md).

## Comparativa

Un mapa aproximado de dónde encaja Wishbench. Basado en documentación pública a diciembre de 2026; los otros proyectos cambian rápido, así que las correcciones son bienvenidas.

| | Wishbench | Obsidian + plugins | Open WebUI | LibreChat | AnythingLLM | Zotero |
|---|---|---|---|---|---|---|
| Tus datos como archivos planos | ✅ | ✅ | ❌ base de datos | ❌ base de datos | ❌ base de datos + almacén vectorial | ⚠️ archivos + SQLite |
| Interfaz web autoalojada | ✅ | ❌ app de escritorio | ✅ | ✅ | ✅ | ❌ app de escritorio |
| Controla CLI de agentes de código (Claude Code, Codex) | ✅ | ⚠️ plugins de la comunidad | ❌ | ❌ | ❌ | ❌ |
| Modelos por API y locales (Ollama, etc.) | ✅ | ⚠️ plugins de la comunidad | ✅ | ✅ | ✅ | ⚠️ plugins |
| Diff + deshacer por archivo de ediciones de IA | ✅ | ⚠️ instantáneas de recuperación | ❌ | ❌ | ❌ | ❌ |
| Multiusuario | ⚠️ propietario + miembros | ⚠️ Sync de pago | ✅ | ✅ | ✅ | ⚠️ bibliotecas de grupo |
| Biblioteca de artículos / lectura de PDF | ⚠️ básica | ⚠️ plugins | ❌ | ❌ | ⚠️ chat con documentos | ✅ excelente |
| RAG sobre documentos | ❌ los agentes buscan en archivos | ⚠️ plugins | ✅ | ✅ | ✅ | ❌ |
| Madurez | inicial, proyecto pequeño | madura | madura | madura | madura | muy madura |

Elige Zotero para gestionar citas; Open WebUI / LibreChat / AnythingLLM para un chat multiusuario pulido sobre modelos y documentos; Obsidian para el mejor editor de notas. Elige Wishbench si quieres que agentes de código y modelos por API trabajen directamente sobre tus propios archivos, con revisión y deshacer.

<a id="roadmap"></a>

## Hoja de ruta

- [x] Biblioteca de artículos, notas, editor de archivos con historial
- [x] Chat con agentes CLI, traspaso entre agentes y cuentas
- [x] Tablero de tareas con instantáneas, diff y deshacer por archivo
- [x] Memoria compartida y plugins con aprobación y sandbox
- [x] Página de GPU, registro de cuota, panel del pipeline de investigación
- [x] Docker Compose, espacio de ejemplo, README en inglés
- [x] Inicio de sesión con contraseña y roles, página de Conexiones, agente de API integrado
- [x] **Interfaz en 6 idiomas** (inglés, vietnamita, chino, japonés, coreano, español)
- [x] **Licencia: Apache-2.0**
- [ ] Poder usar las CLI de agentes desde la imagen Docker
- [ ] Guías de instalación probadas para macOS y Windows (WSL2)
- [ ] Recibos de experimentos escritos por el pipeline (código, datos, parámetros, máquina)
- [ ] Captura desde el móvil (PWA share target), OCR bajo demanda, detección de duplicados
- [ ] Paquete Agent SDK utilizable sin el Hub completo (primero en el monorepo, separado después)
- [ ] Adaptadores de computer use (Playwright, Chrome DevTools)
- [ ] Vídeo de demostración de un flujo de trabajo real
- [ ] Versiones firmadas y registro de cambios

## Preguntas frecuentes

<details>
<summary><b>¿Cuánto cuesta?</b></summary>

Wishbench en sí es gratuito. Pagas los agentes que conectes: una suscripción de Claude o ChatGPT para las CLI, o el uso por tokens de una API. Los modelos locales con Ollama o LM Studio solo cuestan electricidad. El registro de cuota te ayuda a ver el uso de tus suscripciones.
</details>

<details>
<summary><b>¿Qué agente debería usar?</b></summary>

Cualquiera; comparten archivos y reglas. Los agentes CLI (Claude Code, Codex) son los más capaces en trabajos de varios pasos. El agente de API integrado es más sencillo y no tiene shell, así que es la opción más segura para modelos baratos o locales.
</details>

<details>
<summary><b>¿Puedo usarlo totalmente sin conexión con modelos locales?</b></summary>

Sí, el Hub y el agente de API integrado: apunta un proveedor compatible con OpenAI a Ollama (`http://127.0.0.1:11434/v1`), LM Studio o vLLM. Añadir artículos desde arXiv y el plugin Radar necesitan internet. Los modelos locales pequeños siguen peor las reglas del espacio; revisa sus diffs.
</details>

<details>
<summary><b>¿A dónde van mis datos?</b></summary>

Tus archivos se quedan en tu máquina. El texto solo llega a un proveedor de modelos cuando tú (o un agente que iniciaste) lo envías: los agentes CLI mandan lo que leen a su proveedor y los proveedores de API reciben los archivos que lee el agente integrado. Con un modelo local, nada sale de la máquina. `private/` nunca se entrega a los agentes.
</details>

<details>
<summary><b>¿Necesito una GPU?</b></summary>

No. El Hub es una pequeña aplicación de Node.js. La página de GPU es opcional y solo muestra las GPU que ya tienes (en local o por SSH). Una GPU solo importa si quieres ejecutar modelos locales tú mismo.
</details>

<details>
<summary><b>¿Funciona en Windows o macOS?</b></summary>

Se desarrolla en Linux. La CI ejecuta una prueba de humo (arranque del servidor, archivos, chat con archivo adjunto, CLI de agente mediante un shim `.cmd` de npm, comprobación de rutas) y los instaladores en Ubuntu, Windows y macOS. En Windows, instala con `install.ps1` (Node.js o Docker Desktop); WSL2 también funciona. Diferencias en Windows: la página de GPU solo vigila máquinas por SSH y no hay systemd (el instalador usa la carpeta Inicio). Se agradecen informes y correcciones: mira [cómo ayudar a probar](docs/help-test.md) (en inglés).
</details>

<details>
<summary><b>¿Cómo hago copias de seguridad?</b></summary>

Copia dos carpetas: el espacio de trabajo (con cualquier herramienta: `restic`, `borg`, `rsync` o un repositorio git) y `~/.config/mynas-hub` (aprobaciones, instantáneas, usuarios, claves de API; trátala como secreta).
</details>

<details>
<summary><b>¿Por qué archivos planos y no una base de datos?</b></summary>

Para que cualquier herramienta y cualquier agente puedan trabajar con tus datos sin adaptadores, para que puedas irte cuando quieras y para que los diffs y deshacer sean simples operaciones de archivo. A cambio, el Hub recorre carpetas en vez de ejecutar consultas, lo cual basta para un espacio personal o de un equipo pequeño.
</details>

<details>
<summary><b>No soy investigador. ¿Me sirve?</b></summary>

La biblioteca de artículos y el panel del pipeline tienen sabor a investigación, pero el núcleo (archivos + agentes + revisión/deshacer + memoria + plugins) sirve para cualquier nota, documento o escritura. Las secciones que no uses simplemente quedan vacías.
</details>

<details>
<summary><b>¿En qué idiomas está la interfaz?</b></summary>

English, Tiếng Việt, 简体中文, 日本語, 한국어 y Español. La primera vez el Hub sigue el idioma del navegador; cámbialo en la pantalla de inicio de sesión o en **Ajustes → Apariencia** (se guarda por cuenta). Los agentes siguen respondiendo en el idioma en que les escribes. ¿Falta un idioma o una traducción suena rara? Mira [CONTRIBUTING.md](CONTRIBUTING.md#translations).
</details>

## Contribuir

Issues y pull requests son bienvenidos, incluidos los escritos por IA, siempre que tú los hayas revisado y probado. Ejecuta la suite end-to-end antes de enviar; regenera las capturas con [`docs/screenshots/capture.mjs`](docs/screenshots/README.md). Detalles: [CONTRIBUTING.md](CONTRIBUTING.md).

## Agradecimientos

Hecho con [Express](https://expressjs.com/), [Multer](https://github.com/expressjs/multer), [yaml](https://eemeli.org/yaml/), el [SDK de Anthropic](https://github.com/anthropics/anthropic-sdk-typescript) y [Playwright](https://playwright.dev/). Funciona con [Claude Code](https://www.anthropic.com/claude-code), [Codex](https://github.com/openai/codex), Antigravity, [Ollama](https://ollama.com/) y [Tailscale](https://tailscale.com/). Desarrollado con agentes de programación con IA, bajo dirección y revisión humanas. Insignias de [shields.io](https://shields.io/).

## Historial de estrellas

<a href="https://star-history.com/#maihathm/wishbench&Date">
  <img src="https://api.star-history.com/svg?repos=maihathm/wishbench&type=Date" alt="Gráfico del historial de estrellas" width="600">
</a>

<a id="license"></a>

## Licencia

Wishbench se distribuye bajo la [Apache License 2.0](LICENSE). Puedes usarlo, modificarlo y redistribuirlo, también en productos comerciales o de código cerrado, siempre que conserves los avisos de licencia y copyright ([`NOTICE`](NOTICE)) e indiques los archivos que cambiaste. La licencia también concede derechos de patente de los contribuidores. Se ofrece **TAL CUAL**, sin garantía (ver el [aviso](#disclaimer)).
