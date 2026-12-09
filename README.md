# session-manager

Mod Claude Code : une ligne au-dessus du prompt avec les chiffres de la session (tours, vitesse, coût, contexte) et le
temps qui reste avant que le cache du prompt expire, plus un picto pour piloter le keep-warm de cache-tax.

![session-manager : un tour, le cache qui passe en orange, le keep-warm activé depuis sa liste, le contexte qui passe en orange, puis le bouton 🧭 qui ouvre le panneau routine, avec des données fictives](assets/session-manager.gif)

Exemple, trois blocs répartis sur toute la largeur du bandeau (activité, cache, contexte) :

```
Tour 12  ·  🚀 48 tok/s  ·  💰 $0.21 │ $3.40     ┃     ⏳ 42 min  🔥 2 h 15 ⌄     ┃     ▰▰▰▱▱▱ 47 %   🧭  🚢  ×
```

## Le bandeau

| Élément | Exemple | Rôle |
|---|---|---|
| Tour | `Tour 12` | nombre de tours de la conversation, tours interrompus compris ; une conversation reprise compte ses tours passés |
| Vitesse | `🚀 48 tok/s` | tokens générés par seconde au dernier tour |
| Coût | `💰 $0.21 │ $3.40` | coût du dernier tour, puis total de la session ; `💰 $3.40` seul tant qu'aucun tour n'a de coût |
| Cache | `⏳ 42 min` | temps restant avant l'expiration du cache du prompt (une heure après la dernière réponse) |
| Keep-warm | `🔥 2 h 15` | état du keep-warm de cache-tax, et sa liste de choix (ci-dessous) |
| Contexte | `▰▰▰▱▱▱ 47 %` | part de la fenêtre de contexte utilisée ; orange dès 70 %, rouge dès 85 %, avant la compaction automatique |
| Routine | `🧭` | ouvre ou ferme le panneau du mod [routine](https://github.com/TristanEvano/routine) ; présent seulement si routine est installé |
| ez-flow | `🚢` | ouvre ou ferme le panneau du mod [ez-flow](https://github.com/TristanEvano/ez-flow) ; présent seulement si ez-flow est installé |
| `×` | | masque le bandeau jusqu'au redémarrage de Claude Code |

Le cache passe en orange sous 20 minutes et en rouge sous 10 minutes. Sa dernière minute se décompte à la seconde
(`⏳ 45 s`), puis il affiche `❄ froid`. Quand le keep-warm le garde chaud, le décompte disparaît : le picto du
keep-warm suffit.

Le bandeau se rafraîchit à chaque réponse et toutes les minutes, à la seconde pendant la dernière minute du cache. Les
tours des sous-agents ne comptent ni comme tours, ni pour la vitesse, ni pour le cache. Un tour interrompu ou en erreur,
sans réponse du modèle, compte comme tour mais ne change ni la vitesse ni le décompte du cache. Après un `/clear` ou la
reprise d'une autre conversation, le compte des tours et le décompte repartent de zéro.

Sur un terminal étroit, la vitesse (sous 90 colonnes) puis le coût du tour (sous 70 colonnes) disparaissent ; le total
de la session reste. Sans coût fourni par Claude Code, la case coût disparaît. Le bandeau s'efface aussi quand Claude
Code affiche une enquête au-dessus du prompt.

Le mod ne consomme aucun token.

## Le picto keep-warm

Le picto affiche l'état du keep-warm de cache-tax, relu toutes les minutes, à chaque réponse et après chaque choix :

| Picto | État |
|---|---|
| `🔥 2 h 15` / `🔥 toujours` | actif, avec le temps restant, ou sans limite |
| `⏸ en pause` | actif, mais le budget de pings de la pause est atteint : la fenêtre attend le prochain tour |
| `❄ keep-warm` | désactivé, ou sa durée est écoulée |
| `⚠ arrêté` | arrêté par cache-tax ; la liste en donne la raison (`ℹ …`) |

Un clic ouvre la liste :

- **Désactivé (toutes les sessions)**
- **1 h**, **3 h**, **6 h**
- **Toujours (toutes les sessions)**

Le choix lance la commande `/keepwarm` de cache-tax. « Désactivé » et « Toujours » agissent sur toutes les sessions,
pas seulement sur celle du bandeau. La réponse de cache-tax (un refus, par exemple) s'affiche en notification.

Sans cache-tax, le picto n'apparaît pas ; le reste du bandeau s'affiche.

## Le bouton routine

Avec le mod [routine](https://github.com/TristanEvano/routine) 1.9.0 ou plus récent, un `🧭` s'affiche avant le `×` :
il ouvre le panneau routine, ou le ferme quand il est affiché. Sans routine, le bouton n'apparaît pas.

## Le bouton ez-flow

Avec le mod [ez-flow](https://github.com/TristanEvano/ez-flow) 1.1.0 ou plus récent, un `🚢` s'affiche avant le `×` :
il ouvre le panneau ez-flow (comme `/ez-flow`, avec le parcours en cours), ou le ferme quand il est affiché. Sans
ez-flow, le bouton n'apparaît pas.

## Prérequis

Pour le picto, [cache-tax](https://github.com/karanb192/claude-code-mods) installé :

```bash
claude plugin marketplace add karanb192/claude-code-mods
claude plugin install cache-tax@claude-code-mods
```

Régler son option **Display** sur `status` (`/config`) : sinon cache-tax ajoute sa propre ligne au-dessus du prompt.
Un petit texte de cache-tax reste sous le prompt.

## Installation

Depuis la marketplace [claude-mods](https://github.com/TristanEvano/claude-mods) (dépôts privés : votre compte GitHub
doit y avoir accès) :

```bash
claude plugin marketplace add https://github.com/TristanEvano/claude-mods
claude plugin install session-manager@claude-mods --scope user
```

## Développement

```bash
claude plugin validate --profile directory .
claude plugin test .
```
