"""Pack a fresh-server install. Existing servers must merge the grant by hand."""
from pathlib import Path
import sys
from zipfile import ZIP_DEFLATED, ZipFile

out = Path(sys.argv[1])
target = out / f"refract-{sys.argv[2]}-fresh-server.zip"
with ZipFile(target, "w", compression=ZIP_DEFLATED) as archive:
    archive.write(out / "refract.calcite", "plugins/refract.calcite")
    archive.write(Path(__file__).with_name("capabilities.toml"), "plugins/capabilities.toml")
print(f"Fresh servers only (includes a raw_packets grant): {target}")
