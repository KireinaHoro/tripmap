{
  description = "Tripmap travel maps for Python-Markdown";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { self, nixpkgs }:
    let
      eachSystem = nixpkgs.lib.genAttrs [
        "x86_64-linux" "aarch64-linux" "x86_64-darwin" "aarch64-darwin"
      ];
    in {
      lib.mkTrip = { system, id, archive, overrides ? null, strict ? false }:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          packages = self.packages.${system};
          python = pkgs.python3.withPackages (_: [ packages.default ]);
        in assert builtins.match "[a-z0-9][a-z0-9_-]*" id != null;
          pkgs.runCommand "tripmap-${id}" {} ''
            cp ${archive} ${id}.trip.zip
            ${python}/bin/python -m tripmap.mlit resolve ${packages.mlit-index} ${id}.trip.zip "$out" \
              ${pkgs.lib.optionalString (overrides != null) "--overrides ${overrides}"} \
              ${pkgs.lib.optionalString strict "--strict"}
          '';
      packages = eachSystem (system: let
        pkgs = nixpkgs.legacyPackages.${system};
        py = pkgs.python3Packages;
      in {
        mlit-index = let
          source = pkgs.fetchurl {
            url = "https://nlftp.mlit.go.jp/ksj/gml/data/N02/N02-24/N02-24_GML.zip";
            hash = "sha256-UE7v1EEc0P062aUPNdovXaB5SdUUTe12MN8Jcvjeqsc=";
          };
          python = pkgs.python3.withPackages (_: [ self.packages.${system}.default ]);
        in pkgs.runCommand "mlit-n02-24.json" {} ''
          ${python}/bin/python -m tripmap.mlit index ${source} "$out"
        '';
        default = py.buildPythonPackage {
          pname = "tripmap";
          version = "0.1.0";
          src = ./.;
          pyproject = true;
          build-system = [ py.setuptools ];
          dependencies = [ py.markdown ];
          pythonImportsCheck = [ "tripmap" ];
          nativeCheckInputs = [ pkgs.nodejs ];
          checkPhase = ''
            python -m unittest discover -s tests
            node --check tripmap/static/tripmap.js
            node tests/test_walks.js
          '';
        };
      });
      checks = eachSystem (system: { inherit (self.packages.${system}) default; });
      devShells = eachSystem (system: let pkgs = nixpkgs.legacyPackages.${system}; in {
        default = pkgs.mkShell {
          packages = [ (pkgs.python3.withPackages (ps: [ ps.markdown ])) pkgs.nodejs ];
        };
      });
    };
}
