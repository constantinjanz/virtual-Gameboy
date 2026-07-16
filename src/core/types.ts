export interface CartridgeTypeDescriptor {
  readonly code: number;
  readonly name: string;
  readonly known: boolean;
}

export interface CartridgeSizeDescriptor {
  readonly code: number;
  readonly name: string;
  readonly bytes: number | null;
  readonly banks: number | null;
  readonly known: boolean;
  readonly provenance: "documented" | "unofficial" | "unknown";
}

export interface HeaderChecksum {
  readonly stored: number;
  readonly computed: number;
  readonly valid: boolean;
}

export interface CartridgeHeader {
  readonly title: string;
  readonly cgbFlag: number;
  readonly cartridgeType: CartridgeTypeDescriptor;
  readonly romSize: CartridgeSizeDescriptor;
  readonly ramSize: CartridgeSizeDescriptor;
  readonly actualRomSizeBytes: number;
  readonly headerChecksum: HeaderChecksum;
}

export interface Cartridge {
  readonly header: CartridgeHeader;
  read(address: number): number;
  write(address: number, value: number): void;
}
