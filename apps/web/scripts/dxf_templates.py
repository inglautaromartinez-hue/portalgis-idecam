"""Rebuild the two empty drawings with Python 3 and ezdxf==1.4.5.

The shipped JSON keeps export offline, deterministic, and independent of a
server. Regenerate only when changing the templates. Names in braces are
internal numeric fields, never user attributes.
"""
from io import StringIO
import json
from pathlib import Path

import ezdxf

OUT = Path(__file__).resolve().parents[1] / "src" / "dxfTemplates.json"
ezdxf.options.write_fixed_meta_data_for_testing = True


def drawing(version):
    doc = ezdxf.new(version, units=ezdxf.units.M)
    doc.header["$LUPREC"] = 4
    doc.header["$DIMSTYLE"] = "Standard"
    model = doc.modelspace()
    # Unique sentinel values also populate the model LAYOUT, not just HEADER.
    model.dxf.extmin = (2110001, 6110001, 0)
    model.dxf.extmax = (2110002, 6110002, 0)
    model.dxf.limmin = doc.header["$LIMMIN"] = (2110003, 6110003)
    model.dxf.limmax = doc.header["$LIMMAX"] = (2110004, 6110004)
    doc.set_modelspace_vport(123456.0, center=(2110005, 6110005))
    layer = doc.layers.add("PARCEL_TEMPLATE")
    out = StringIO()
    doc.write(out)
    lines = out.getvalue().splitlines()
    tags = [(int(k), v) for k, v in zip(lines[::2], lines[1::2], strict=True)]
    assert int(doc.header["$HANDSEED"], 16) < 0x100
    assert not doc.audit().has_errors

    # Keep one prototype LAYER. Its table owner and plot style must match
    # the rest of the drawing. Dynamic handles are allocated from 0x100.
    start = tags.index((5, layer.dxf.handle)) - 1
    end = tags.index((0, "ENDTAB"), start)
    assert tags[start] == (0, "LAYER")
    prototype = tags[start:end]
    prototype[1] = (5, "{handle}")
    prototype[prototype.index((2, "PARCEL_TEMPLATE"))] = (2, "{name}")
    count = tags.index((0, "LAYER")) - 1
    assert tags[count] == (70, "3")
    tags[count] = (70, "{count}")
    tags[start:end] = [(None, "{layers}")]
    entities = tags.index((2, "ENTITIES")) + 1
    assert tags[entities] == (0, "ENDSEC")
    tags.insert(entities, (None, "{entities}"))
    tags[tags.index((9, "$HANDSEED")) + 1] = (5, "{next}")

    # Omit the sample drawing's timestamps and IDs. Readers initialize these.
    for name in ("$FINGERPRINTGUID", "$VERSIONGUID", "$TDCREATE", "$TDUPDATE",
                 "$TDUCREATE", "$TDUUPDATE"):
        if (9, name) in tags:
            i = tags.index((9, name))
            del tags[i:i+2]

    fields = {"123456.0": "{height}"}
    for axis, prefix in (("X", "2"), ("Y", "6")):
        for i, field in enumerate(("min", "max", "low", "high", "center"), 1):
            fields[f"{prefix}11000{i}.0"] = "{" + field + axis + "}"
    assert fields.keys() <= {v for _, v in tags}

    # Some readers (including LibreDWG) also look up model space by the
    # conventional 1F handle. Preserve every reference to the displaced material.
    model_handle = model.block_record_handle
    if version == "R2000":
        assert doc.entitydb["1F"].dxftype() == "MATERIAL"
        swap = {model_handle: "1F", "1F": model_handle}
        tags = [(k, swap.get(v, v) if k is not None and (k in (5, 105) or 320 <= k <= 369
                 or 390 <= k <= 399) else v) for k, v in tags]
        model_handle = "1F"

    # Keep a separate JSON line per DXF record for reviewable regeneration.
    records = []
    for code, value in tags:
        if code in (0, 9, None) or records[-1].startswith("{"):
            records.append("")
        if code is None:
            records[-1] = value
        else:
            records[-1] += f"{code}\n{fields.get(value, value)}\n"
    return dict(model=model_handle, layer="".join(
        f"{k}\n{v}\n" for k, v in prototype), records=records)


if __name__ == "__main__":
    data = {v: drawing(v) for v in ("R2000", "R12")}
    OUT.write_text(json.dumps(data, indent=2) + "\n", encoding="ascii")
