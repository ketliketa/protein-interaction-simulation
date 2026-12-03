from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from fetch_structures import get_protein_structure_and_info
from docking import simulate_docking
import os
import tempfile

app = Flask(__name__)
CORS(app)

MODEL_DIR = os.path.join(tempfile.gettempdir(), "models")
os.makedirs(MODEL_DIR, exist_ok=True)


@app.route("/", methods=["GET"])
@app.route("/health", methods=["GET"])
def health():
    return jsonify({
        "status": "online",
        "service": "Protein Interaction API"
    }), 200


@app.route("/protein", methods=["POST"])
def get_protein():
    data = request.get_json(silent=True) or {}
    name = data.get("protein")

    if not isinstance(name, str) or not name.strip():
        return jsonify({
            "error": "Emri i proteinës mungon"
        }), 400

    try:
        result = get_protein_structure_and_info(name)
        return jsonify(result)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/dock", methods=["POST"])
def dock_proteins():
    data = request.get_json(silent=True) or {}
    paths = []

    for key in ("file1", "file2"):
        value = data.get(key)

        if not isinstance(value, str):
            return jsonify({"error": "Skedarët mungojnë"}), 400

        path = os.path.realpath(value)

        if (
            os.path.commonpath([MODEL_DIR, path]) != MODEL_DIR
            or not path.lower().endswith(".pdb")
            or not os.path.isfile(path)
        ):
            return jsonify({
                "error": "Skedari PDB nuk është i disponueshëm"
            }), 400

        paths.append(path)

    try:
        result = simulate_docking(*paths)
        return jsonify(result)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/static/<path:filename>")
def static_files(filename):
    return send_from_directory(MODEL_DIR, filename)


if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 5000)),
        debug=False
    )
