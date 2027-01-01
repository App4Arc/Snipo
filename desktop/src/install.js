// The last step of an update on Mac and Linux, run by sh after the download was checked.

// Puts the new Snipo.app in the place of the old one. $1 process of the old one, $2 the DMG,
// $3 Snipo.app, $4 the build it must be. Whatever goes wrong, a working Snipo starts again.
export const MAC = `
app="$3"; w="$(mktemp -d "$(dirname "$app")/.snipo.XXXXXX")" || w=""; how=--update-failed
done_() {
  [ -d "$app" ] || mv "$w/old.app" "$app"
  if [ -n "$w" ]; then hdiutil detach -quiet -force "$w/disk" 2>/dev/null; rm -rf "$w"; fi
  open "$app" --args "$how"
}
trap done_ EXIT
i=0; while kill -0 "$1" 2>/dev/null && [ $i -lt 150 ]; do sleep 0.2; i=$((i+1)); done
kill -0 "$1" 2>/dev/null && exit 1
set -e
[ -n "$w" ]; mkdir "$w/disk"
hdiutil attach -quiet -nobrowse -readonly -mountpoint "$w/disk" "$2"
ditto "$w/disk/Snipo.app" "$w/new.app"
codesign --verify --deep --strict "$w/new.app"
[ "$(plutil -extract CFBundleIdentifier raw "$w/new.app/Contents/Info.plist")" = com.app4arc.snipo ]
[ "$(plutil -extract CFBundleVersion raw "$w/new.app/Contents/Info.plist")" = "$4" ]
mv "$app" "$w/old.app"; mv "$w/new.app" "$app"
how=--updated
`;

// As root, after the system asked for the password. The file is copied out of the user's
// reach and checked there again. $1 the package, $2 its name, $3 its SHA-256.
export const LINUX = `
set -e; PATH=/usr/sbin:/usr/bin:/sbin:/bin; export PATH DEBIAN_FRONTEND=noninteractive
d="$(mktemp -d /var/tmp/snipo.XXXXXX)"; trap 'rm -rf "$d"' EXIT
cp "$1" "$d/$2"; echo "$3  $d/$2" | sha256sum -c - >/dev/null
chmod 755 "$d"; chmod 644 "$d/$2"
case "$2" in
  *.deb) apt-get install -y "$d/$2" ;;
  *) if command -v dnf >/dev/null; then dnf install -y --nogpgcheck "$d/$2"; elif command -v zypper >/dev/null; then zypper -n --no-gpg-checks install "$d/$2"; else rpm -U "$d/$2"; fi ;;
esac
`;
