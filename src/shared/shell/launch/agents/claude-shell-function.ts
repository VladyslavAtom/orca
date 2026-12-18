import {
  ORCA_IMAGE_PROTOCOL_ENV,
  ORCA_IMAGE_PROTOCOL_VALUE
} from '../../../terminal/images/terminal-image-protocol'
import {
  CLAUDE_HOOK_PLUGIN_DIR_ENV,
  CLAUDE_MANAGED_HOOK_COMMAND_PATTERN
} from '../../../agent-hook-listener/providers/claude/claude-hook-plugin'
import {
  CLAUDE_PROFILE_MISSING_MESSAGE,
  CLAUDE_ROUTE_SUFFIX
} from '../../../agent-accounts/claude/claude-profile-routing'

const ROUTE_DAMAGED =
  "Orca: this terminal's Claude account file is missing or damaged. Open a new terminal."
// printf format: no quotes or percent signs besides the label.
const RESUME_REFUSAL =
  'Orca: this conversation belongs to the Claude account %s. Resume it from Orca, which opens it on that account.'

/**
 * Re-read account selection on every launch in Orca-routed panes with a real claude binary.
 * Missing/empty global pointer restores the user's config; another pane override wins. Route
 * files (project/account) refuse when missing or damaged, never create a missing account folder,
 * and refuse a typed `--resume <id>` of a conversation recorded on another account.
 * Create account homes without a login silently and unset CLAUDE_CODE_OAUTH_TOKEN on managed
 * profiles (via `env -u`, which clears readonly exports too) while preserving non-OAuth Anthropic
 * auth. Refuse nonabsolute pointers rather than run under the wrong account.
 *
 * Shell invariants kept out of the emitted script to preserve worker bundle budget:
 * - `typeset -f`: a user's own claude function wins; `command -v` prints bare names (`-x` checks cwd).
 * - Hook plugin: only attach when the config folder has no Orca hooks yet; Windows paths split on `;`.
 * - WSL pointers start with `~/`, resolved against guest `$HOME`.
 * - `exec` + `unset -f`: keeps Claude leading the foreground group in bash (where `exec` only runs external binaries, not `command`) and avoids zsh function recursion or hijacking (`claude` or a user `env` such as grc).
 * - MSYS/Cygwin: exec Claude directly since exec of MSYS `env` orphans it from the pane tree; `command` (zsh: `posix_builtins`) turns a readonly error into the `env` fallback.
 * - `mkdir -p -m 700`: matches Orca's private credentials folder mode.
 */
export function getPosixClaudeShellFunction(): string {
  return `__orca_claude_binary="$(unalias claude 2>/dev/null || :; command -v claude 2>/dev/null || :)"
if ! typeset -f claude >/dev/null 2>&1 && [[ -n "\${__orca_claude_binary:-}" && -x "\${__orca_claude_binary}" ]] &&
   [[ -n "\${ORCA_CLAUDE_PROFILE_POINTER:-}" || -n "\${${CLAUDE_HOOK_PLUGIN_DIR_ENV}:-}" || "\${${ORCA_IMAGE_PROTOCOL_ENV}:-}" == '${ORCA_IMAGE_PROTOCOL_VALUE}' ]]; then
  function __orca_claude_hook_plugin {
    local __orca_plugin="\${${CLAUDE_HOOK_PLUGIN_DIR_ENV}:-}" __orca_sep=':'
    __orca_claude_plugins=
    [ -n "$1" ] && [ "$1" != "\${ORCA_CLAUDE_INJECTED_CONFIG_DIR:-}" ] && [ -n "$__orca_plugin" ] || return 0
    case "$__orca_plugin" in [A-Za-z]:*) __orca_sep=';' ;; esac
    case "$__orca_sep\${CLAUDE_CODE_PLUGIN_DIRS:-}$__orca_sep" in *"$__orca_sep$__orca_plugin$__orca_sep"*) return 0 ;; esac
    [ -f "$__orca_plugin/hooks/hooks.json" ] || return 0
    ! grep -qsE '${CLAUDE_MANAGED_HOOK_COMMAND_PATTERN}' "$1/settings.json" || return 0
    __orca_claude_plugins="\${CLAUDE_CODE_PLUGIN_DIRS:+$CLAUDE_CODE_PLUGIN_DIRS$__orca_sep}$__orca_plugin"
  }
  function claude {
    local __orca_claude_home __orca_claude_pointer="\${ORCA_CLAUDE_PROFILE_POINTER:-}" __orca_claude_plugins __orca_claude_key= __orca_claude_owners= __orca_claude_arg __orca_claude_prev= __orca_claude_resume= __orca_claude_owner
    if [ -n "\${ORCA_CLAUDE_ACCOUNT_NOTICE:-}" ]; then printf '%s\n' "$ORCA_CLAUDE_ACCOUNT_NOTICE" >&2; unset ORCA_CLAUDE_ACCOUNT_NOTICE; fi
    if [[ "\${${ORCA_IMAGE_PROTOCOL_ENV}:-}" == '${ORCA_IMAGE_PROTOCOL_VALUE}' && -z "\${CLAUDE_CODE_FORCE_TERMINAL_IMAGES+x}" ]]; then
      local -x CLAUDE_CODE_FORCE_TERMINAL_IMAGES=1
    fi
    if [ -z "$__orca_claude_pointer" ]; then
      __orca_claude_hook_plugin "\${CLAUDE_CONFIG_DIR:-}"
      if [ -n "$__orca_claude_plugins" ]; then local -x CLAUDE_CODE_PLUGIN_DIRS="$__orca_claude_plugins"; fi
      command claude "$@"; return
    fi
    case "$__orca_claude_pointer" in '~/'*) __orca_claude_pointer="\${HOME:-}/\${__orca_claude_pointer#??}" ;; esac
    case "$__orca_claude_pointer" in
      *'${CLAUDE_ROUTE_SUFFIX}') { { IFS= read -r __orca_claude_key && IFS= read -r __orca_claude_home && { IFS= read -r __orca_claude_owners || :; }; } < "$__orca_claude_pointer"; } 2>/dev/null || __orca_claude_key=
        case "$__orca_claude_key" in 'Orca: '*) ;; ''|*[!A-Za-z0-9_-]*) __orca_claude_key="${ROUTE_DAMAGED}" ;; system-default) __orca_claude_home= ;; esac ;;
      *) __orca_claude_home="$(cat "$__orca_claude_pointer" 2>/dev/null || :)" ;;
    esac
    if [ -n "\${CLAUDE_CONFIG_DIR:-}" ] && [ "$CLAUDE_CONFIG_DIR" != "\${ORCA_CLAUDE_INJECTED_CONFIG_DIR:-}" ] &&
      { [ -z "\${ORCA_CLAUDE_USER_CONFIG_DIR:-}" ] || [ "\${CLAUDE_CONFIG_DIR%/}" != "\${ORCA_CLAUDE_USER_CONFIG_DIR%/}" ]; }; then
      __orca_claude_hook_plugin "$CLAUDE_CONFIG_DIR"
      if [ -n "$__orca_claude_plugins" ]; then local -x CLAUDE_CODE_PLUGIN_DIRS="$__orca_claude_plugins"; fi
      command claude "$@"; return
    fi
    case "$__orca_claude_key" in 'Orca: '*) printf '%s\n' "$__orca_claude_key" >&2; return 1 ;; esac
    for __orca_claude_arg in "$@"; do
      case "$__orca_claude_prev" in -r|--resume) __orca_claude_resume="$__orca_claude_arg" ;; esac
      case "$__orca_claude_arg" in --resume=*) __orca_claude_resume="\${__orca_claude_arg#--resume=}" ;; esac
      __orca_claude_prev="$__orca_claude_arg"
    done
    case "$__orca_claude_key:$__orca_claude_resume" in :*|*:|*:*[!A-Za-z0-9-]*) ;; *)
      __orca_claude_owner="$(grep -m1 "^$__orca_claude_resume " "$__orca_claude_owners" 2>/dev/null || :)"; __orca_claude_owner="\${__orca_claude_owner#* }"
      if [ -n "$__orca_claude_owner" ] && [ "\${__orca_claude_owner%% *}" != "$__orca_claude_key" ]; then
        printf '${RESUME_REFUSAL}\n' "\${__orca_claude_owner#* }" >&2; return 1
      fi ;;
    esac
    if [ -z "$__orca_claude_home" ] && [ -n "\${CLAUDE_CONFIG_DIR:-}" ] && [ -n "\${ORCA_CLAUDE_USER_CONFIG_DIR:-}" ]; then
      __orca_claude_hook_plugin "$ORCA_CLAUDE_USER_CONFIG_DIR"
      ( unset ORCA_CLAUDE_INJECTED_CONFIG_DIR; export CLAUDE_CONFIG_DIR="$ORCA_CLAUDE_USER_CONFIG_DIR"
        [ -z "$__orca_claude_plugins" ] || export CLAUDE_CODE_PLUGIN_DIRS="$__orca_claude_plugins"; unset -f claude; exec claude "$@" ); return
    fi
    if [ -z "$__orca_claude_home" ]; then
      ( unset CLAUDE_CONFIG_DIR ORCA_CLAUDE_INJECTED_CONFIG_DIR; unset -f claude; exec claude "$@" ); return
    fi
    case "$__orca_claude_home" in /*|[A-Za-z]:*) ;; *) printf '%s\n' "$__orca_claude_home" >&2; return 1 ;; esac
    [ -d "$__orca_claude_home" ] || [ -n "$__orca_claude_key" ] || mkdir -p -m 700 -- "$__orca_claude_home" 2>/dev/null
    [ -d "$__orca_claude_home" ] || [ -z "$__orca_claude_key" ] || { printf '%s\n' "Orca: ${CLAUDE_PROFILE_MISSING_MESSAGE}" >&2; return 1; }
    ( case "\${OSTYPE:-}" in msys*|cygwin*) [ -z "\${ZSH_VERSION:-}" ] || setopt posix_builtins
        command unset CLAUDE_CODE_OAUTH_TOKEN 2>/dev/null &&
          command export CLAUDE_CONFIG_DIR="$__orca_claude_home" ORCA_CLAUDE_INJECTED_CONFIG_DIR="$__orca_claude_home" 2>/dev/null &&
          { unset -f claude; exec claude "$@"; } ;; esac
      unset -f env 2>/dev/null || :; exec env -u CLAUDE_CODE_OAUTH_TOKEN CLAUDE_CONFIG_DIR="$__orca_claude_home" ORCA_CLAUDE_INJECTED_CONFIG_DIR="$__orca_claude_home" claude "$@" )
  }
fi
unset __orca_claude_binary
`
}

/**
 * Leading newline separates the preceding codex fragment, which has no trailing newline.
 * Uses `command env` because a user `env` function (e.g. grc's) pipes stdout and puts Claude in --print mode.
 */
export function getFishClaudeShellFunction(): string {
  return `
set -l __orca_claude_type (type -t claude 2>/dev/null)
if test "$__orca_claude_type" = file; and begin; test -n "$ORCA_CLAUDE_PROFILE_POINTER"; or test -n "$${CLAUDE_HOOK_PLUGIN_DIR_ENV}"; or test "$${ORCA_IMAGE_PROTOCOL_ENV}" = '${ORCA_IMAGE_PROTOCOL_VALUE}'; end
  function __orca_claude_hook_plugin
    set -l plugin "$${CLAUDE_HOOK_PLUGIN_DIR_ENV}"
    test -n "$argv[1]"; and test "$argv[1]" != "$ORCA_CLAUDE_INJECTED_CONFIG_DIR"; and test -n "$plugin"; or return 0
    set -l sep ':'
    string match -qr '^[A-Za-z]:' -- "$plugin"; and set sep ';'
    contains -- "$plugin" (string split -- $sep "$CLAUDE_CODE_PLUGIN_DIRS"); and return 0
    test -f "$plugin/hooks/hooks.json"; or return 0
    test -f "$argv[1]/settings.json"; and string match -qr -- '${CLAUDE_MANAGED_HOOK_COMMAND_PATTERN}' < "$argv[1]/settings.json"; and return 0
    if test -n "$CLAUDE_CODE_PLUGIN_DIRS"; echo "$CLAUDE_CODE_PLUGIN_DIRS$sep$plugin"; else; echo "$plugin"; end
  end
  function claude
    if test -n "$ORCA_CLAUDE_ACCOUNT_NOTICE"; printf '%s\n' "$ORCA_CLAUDE_ACCOUNT_NOTICE" >&2; set -e ORCA_CLAUDE_ACCOUNT_NOTICE; end
    test "$${ORCA_IMAGE_PROTOCOL_ENV}" = '${ORCA_IMAGE_PROTOCOL_VALUE}'; and not set -q CLAUDE_CODE_FORCE_TERMINAL_IMAGES; and set -lx CLAUDE_CODE_FORCE_TERMINAL_IMAGES 1
    if test -z "$ORCA_CLAUDE_PROFILE_POINTER"
      set -l plugins (__orca_claude_hook_plugin "$CLAUDE_CONFIG_DIR")
      test -n "$plugins"; and set -lx CLAUDE_CODE_PLUGIN_DIRS "$plugins"
      command claude $argv
      return $status
    end
    set -l pointer (string replace -r '^~/' "$HOME/" -- "$ORCA_CLAUDE_PROFILE_POINTER")
    set -l profile (cat "$pointer" 2>/dev/null)
    set -l key
    set -l owners
    if string match -q -- '*${CLAUDE_ROUTE_SUFFIX}' "$pointer"
      set -l lines $profile
      set key "$lines[1]"
      set profile "$lines[2]"
      set owners "$lines[3]"
      if not string match -q -- 'Orca: *' "$key"; and begin; test (count $lines) -lt 2; or not string match -qr -- '^[A-Za-z0-9_-]+$' "$key"; end
        set key "${ROUTE_DAMAGED}"
      end
      test "$key" = system-default; and set profile ''
    end
    set -l own (string trim -r -c / -- "$ORCA_CLAUDE_USER_CONFIG_DIR")
    set -l current (string trim -r -c / -- "$CLAUDE_CONFIG_DIR")
    if test -n "$CLAUDE_CONFIG_DIR"; and test "$CLAUDE_CONFIG_DIR" != "$ORCA_CLAUDE_INJECTED_CONFIG_DIR"; and begin; test -z "$own"; or test "$current" != "$own"; end
      set -l plugins (__orca_claude_hook_plugin "$CLAUDE_CONFIG_DIR")
      test -n "$plugins"; and set -lx CLAUDE_CODE_PLUGIN_DIRS "$plugins"
      command claude $argv
      return $status
    end
    if string match -q -- 'Orca: *' "$key"
      printf '%s\n' "$key" >&2
      return 1
    end
    set -l resume
    set -l prev
    for arg in $argv
      contains -- "$prev" -r --resume; and set resume "$arg"
      string match -q -- '--resume=*' "$arg"; and set resume (string replace -- '--resume=' '' "$arg")
      set prev "$arg"
    end
    if test -n "$key"; and test -f "$owners"; and string match -qr -- '^[A-Za-z0-9-]+$' "$resume"
      set -l owner (string match -r -- "^$resume (\\S+) (.*)" < "$owners")
      if test -n "$owner[2]"; and test "$owner[2]" != "$key"
        printf '${RESUME_REFUSAL}\n' "$owner[3]" >&2
        return 1
      end
    end
    if test -z "$profile"; and test -n "$CLAUDE_CONFIG_DIR"; and test -n "$ORCA_CLAUDE_USER_CONFIG_DIR"
      set -l plugins (__orca_claude_hook_plugin "$ORCA_CLAUDE_USER_CONFIG_DIR")
      test -n "$plugins"; and set -lx CLAUDE_CODE_PLUGIN_DIRS "$plugins"
      command env -u ORCA_CLAUDE_INJECTED_CONFIG_DIR CLAUDE_CONFIG_DIR="$ORCA_CLAUDE_USER_CONFIG_DIR" claude $argv
      return $status
    end
    if test -z "$profile"
      command env -u CLAUDE_CONFIG_DIR -u ORCA_CLAUDE_INJECTED_CONFIG_DIR claude $argv
      return $status
    end
    if not string match -qr '^(/|[A-Za-z]:)' -- "$profile"
      printf '%s\n' "$profile" >&2
      return 1
    end
    test -d "$profile"; or test -n "$key"; or mkdir -p -m 700 -- "$profile" 2>/dev/null
    if not test -d "$profile"; and test -n "$key"
      printf '%s\n' "Orca: ${CLAUDE_PROFILE_MISSING_MESSAGE}" >&2
      return 1
    end
    command env -u CLAUDE_CODE_OAUTH_TOKEN CLAUDE_CONFIG_DIR="$profile" ORCA_CLAUDE_INJECTED_CONFIG_DIR="$profile" claude $argv
  end
end
set -e __orca_claude_type
`
}

/**
 * PowerShell wrapper: normalizes Windows path separators when comparing user config dir,
 * preserves pane-local overrides, attaches Orca's hook plugin when absent, and restores env via
 * `Remove-Item` (on .NET 9+, setting `$null` writes `""` instead of deleting the env var).
 */
export function getPowerShellClaudeShellFunction(): string {
  return `$orcaClaudeCommand = Get-Command claude -ErrorAction SilentlyContinue | Select-Object -First 1
if (($env:ORCA_CLAUDE_PROFILE_POINTER -or $env:${CLAUDE_HOOK_PLUGIN_DIR_ENV} -or $env:${ORCA_IMAGE_PROTOCOL_ENV} -ceq '${ORCA_IMAGE_PROTOCOL_VALUE}') -and $orcaClaudeCommand -and
    $orcaClaudeCommand.CommandType -in @("Application", "ExternalScript")) {
function Global:claude {
    $names = @('CLAUDE_CONFIG_DIR', 'ORCA_CLAUDE_INJECTED_CONFIG_DIR', 'CLAUDE_CODE_FORCE_TERMINAL_IMAGES', 'CLAUDE_CODE_PLUGIN_DIRS', 'CLAUDE_CODE_OAUTH_TOKEN')
    $saved = @{}
    foreach ($name in $names) { $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
    try {
        if ($env:${ORCA_IMAGE_PROTOCOL_ENV} -ceq '${ORCA_IMAGE_PROTOCOL_VALUE}' -and -not (Test-Path Env:CLAUDE_CODE_FORCE_TERMINAL_IMAGES)) {
            $env:CLAUDE_CODE_FORCE_TERMINAL_IMAGES = '1'
        }
        if ($env:ORCA_CLAUDE_ACCOUNT_NOTICE) {
            [Console]::Error.WriteLine($env:ORCA_CLAUDE_ACCOUNT_NOTICE)
            Remove-Item Env:ORCA_CLAUDE_ACCOUNT_NOTICE -ErrorAction SilentlyContinue
        }
        $orcaClaudeHome = ''
        if ($env:ORCA_CLAUDE_PROFILE_POINTER -and (Test-Path -LiteralPath $env:ORCA_CLAUDE_PROFILE_POINTER -PathType Leaf)) {
            $orcaClaudeHome = [IO.File]::ReadAllText($env:ORCA_CLAUDE_PROFILE_POINTER).TrimEnd()
        }
        $orcaRoute = "$env:ORCA_CLAUDE_PROFILE_POINTER".EndsWith('${CLAUDE_ROUTE_SUFFIX}')
        $orcaRefusal = ''
        if ($orcaRoute) {
            $lines = @($orcaClaudeHome.Split([char]10) | ForEach-Object { $_.TrimEnd([char]13) })
            if ($lines[0] -like 'Orca: *') { $orcaRefusal = $lines[0] }
            elseif ($lines.Count -lt 2 -or $lines[0] -notmatch '^[A-Za-z0-9_-]+$') { $orcaRefusal = "${ROUTE_DAMAGED}" }
            $orcaClaudeHome = if ($lines.Count -ge 2 -and $lines[0] -ne 'system-default') { $lines[1] } else { '' }
        }
        $own = ("$env:ORCA_CLAUDE_USER_CONFIG_DIR" -replace '/', '\\').TrimEnd('\\')
        if (-not $env:ORCA_CLAUDE_PROFILE_POINTER -or (
            $env:CLAUDE_CONFIG_DIR -and $env:CLAUDE_CONFIG_DIR -ne $env:ORCA_CLAUDE_INJECTED_CONFIG_DIR -and
            (-not $own -or ("$env:CLAUDE_CONFIG_DIR" -replace '/', '\\').TrimEnd('\\') -ne $own))) {
        } elseif ($orcaRefusal) {
            [Console]::Error.WriteLine($orcaRefusal)
            $global:LASTEXITCODE = 1
            return
        } elseif (-not $orcaClaudeHome) {
            Remove-Item Env:ORCA_CLAUDE_INJECTED_CONFIG_DIR -ErrorAction SilentlyContinue
            if ($env:CLAUDE_CONFIG_DIR -and $env:ORCA_CLAUDE_USER_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR = $env:ORCA_CLAUDE_USER_CONFIG_DIR }
            else { Remove-Item Env:CLAUDE_CONFIG_DIR -ErrorAction SilentlyContinue }
        } elseif (-not [IO.Path]::IsPathRooted($orcaClaudeHome) -or ($orcaRoute -and -not [IO.Directory]::Exists($orcaClaudeHome))) {
            [Console]::Error.WriteLine($(if ($orcaRoute) { "Orca: ${CLAUDE_PROFILE_MISSING_MESSAGE}" } else { $orcaClaudeHome }))
            $global:LASTEXITCODE = 1
            return
        } else {
            if (-not [IO.Directory]::Exists($orcaClaudeHome)) { $null = New-Item -ItemType Directory -Path $orcaClaudeHome -Force -ErrorAction SilentlyContinue }
            Remove-Item Env:CLAUDE_CODE_OAUTH_TOKEN -ErrorAction SilentlyContinue
            $env:CLAUDE_CONFIG_DIR = $orcaClaudeHome
            $env:ORCA_CLAUDE_INJECTED_CONFIG_DIR = $orcaClaudeHome
        }
        $orcaPlugin = $env:${CLAUDE_HOOK_PLUGIN_DIR_ENV}
        $orcaConfig = $env:CLAUDE_CONFIG_DIR
        $sep = [IO.Path]::PathSeparator
        $plugins = @("$env:CLAUDE_CODE_PLUGIN_DIRS".Split($sep) | Where-Object { $_ })
        if ($orcaPlugin -and $orcaConfig -and $orcaConfig -ne $env:ORCA_CLAUDE_INJECTED_CONFIG_DIR -and $plugins -notcontains $orcaPlugin -and
            (Test-Path -LiteralPath (Join-Path $orcaPlugin 'hooks/hooks.json') -PathType Leaf) -and
            -not (Select-String -Quiet -Pattern '${CLAUDE_MANAGED_HOOK_COMMAND_PATTERN}' -LiteralPath (Join-Path $orcaConfig 'settings.json') -ErrorAction SilentlyContinue)) {
            $env:CLAUDE_CODE_PLUGIN_DIRS = (@($plugins) + $orcaPlugin) -join $sep
        }
        $binary = Get-Command claude -CommandType Application,ExternalScript -ErrorAction Stop | Select-Object -First 1
        $claudeArgs = @(__OrcaEscapeNativeArgs $binary.Source $args)
        if ($MyInvocation.ExpectingInput) { $input | & $binary.Source @claudeArgs } else { & $binary.Source @claudeArgs }
        $global:LASTEXITCODE = $LASTEXITCODE
    } catch { $global:LASTEXITCODE = 1; Write-Error $_ -ErrorAction Continue }
    finally {
        foreach ($name in $names) {
            if ($null -eq $saved[$name]) { Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue }
            else { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
        }
    }
}
}
Remove-Variable orcaClaudeCommand -ErrorAction SilentlyContinue
`
}
