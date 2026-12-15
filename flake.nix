{
  description = "lean-oracles development environment";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
    in
    {
      devShells = forAllSystems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
        in
        {
          default = pkgs.mkShell {
            # elan rather than pkgs.lean4: the extractor reads .olean files, so it has to
            # build with the exact toolchain the lean-toolchain files pin.
            packages = [
              pkgs.elan
              pkgs.nodejs_24
            ];
          };
        }
      );
    };
}
