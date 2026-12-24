# La web del proyecto

Dos publicaciones, un mismo origen: `MANUSCRITO/` → `git push` → `Chamacoi/Los-Archivos`.

| Sitio | Qué sirve | Se actualiza |
|---|---|---|
| `chamacoi.github.io/Los-Archivos` | El repo entero, tal cual | En cada push (GitHub Pages) |
| `losarchivosvercel.vercel.app` | El mismo repo, con funciones serverless | En cada push (Vercel, proyecto `los_archivos_vercel`) |

`SINOPSIS/` y `MATERIALES/` no están en git y `.vercelignore` los excluye de cualquier despliegue hecho
desde local. Comprobado: responden 404 en el dominio.

## El agente de capítulos (`/agente.html`)

Escribe un capítulo **sección a sección** con el régimen del propio repositorio: la función `api/seccion`
descarga de GitHub el dossier del capítulo, el cierre del anterior, `PERSONAS.md`, el régimen de
`00-LEEME.md` y el método, y pide una sección por llamada. El tope del plan hobby es de 60 s por función,
y por eso no cabe un capítulo entero de una vez.

`api/verificar` pasa la rúbrica sobre el texto generado: encabezado, 3-6 secciones, presupuesto ±20 %,
proporción de citas, primera persona, adverbios de valoración, cierre con tesis, frases prohibidas y
posibles nombres inventados. Es una comprobación **reducida**: no sustituye a
`escritura/bin/nk verificar --rubrica`, que además contrasta canon y nombres contra `PERSONAS`.

## Quién pone el modelo

En este orden, y sin que ningún visitante tenga que pegar nada:

1. **Vercel AI Gateway** con el token OIDC del despliegue (`x-vercel-oidc-token`). No necesita ninguna
   clave. Requiere tarjeta en el dashboard para usar el crédito gratuito: está **sin activar**.
2. **`OPENROUTER_API_KEY`** como variable del proyecto. Sin tarjeta. Está **sin configurar**.
3. `AGENTE_DEMO_SIN_CLAVE=1` enchufa un servicio público sin clave, con el prompt recortado a 16.000
   caracteres. **Es la vía encendida hoy** (2026-12-24). Calidad de demostración: en la prueba inventó
   canon —una etiqueta «Caja IV — 31.12.26», con año, que el libro no hace— porque el prompt compacto
   pierde parte del régimen. El texto del visitante, en esta vía, sale del proyecto.

**No hay BYOK**: la página no pide claves a nadie, por decisión del autor. Si 1 y 2 no están, la vía 3 es
la única, y con ella apagada `/api/seccion` responde con el motivo exacto y no genera.

## Configurar la vía sin tarjeta

```bash
read -rs K && printf '%s' "$K" | vercel env add OPENROUTER_API_KEY production && unset K
```

Después hace falta un despliegue nuevo. No hay que redesplegar a mano: el siguiente `git push` lo hace.

## Cuotas

`api/seccion` lleva un contador **en memoria por instancia**: 15 secciones por hora y dirección IP, 200
al día en total. Frena el abuso casual, no un ataque decidido. Si algún día hay que limitar de verdad, el
sitio adecuado es un KV o un contador en el repositorio.
