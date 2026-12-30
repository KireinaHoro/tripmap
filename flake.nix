{
  description = "Tripmap travel maps for Python-Markdown";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { self, nixpkgs }:
    let
      eachSystem = nixpkgs.lib.genAttrs [
        "x86_64-linux" "aarch64-linux" "x86_64-darwin" "aarch64-darwin"
      ];
    in {
      packages = eachSystem (system: let
        pkgs = nixpkgs.legacyPackages.${system};
        py = pkgs.python3Packages;
      in {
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
