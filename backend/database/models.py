from sqlalchemy import Column, Integer, String, Boolean, ForeignKey, DateTime, Float
from sqlalchemy.orm import declarative_base, relationship
import datetime

Base = declarative_base()

class Uma(Base):
    __tablename__ = "umas"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, unique=True, index=True, nullable=False)
    image_url = Column(String, nullable=True) # Локальный путь к картинке
    
    profiles = relationship("Profile", back_populates="uma", cascade="all, delete-orphan")

class Profile(Base):
    __tablename__ = "profiles"
    id = Column(Integer, primary_key=True, index=True)
    uma_id = Column(Integer, ForeignKey("umas.id"), nullable=False)
    description = Column(String) # Например "Рейтинг SS+"
    
    # Новая логика слотов (например: "sprint_1", "mile_2" и т.д. Если null - не активна)
    active_slot = Column(String, nullable=True, unique=True)
    
    created_at = Column(DateTime, default=lambda: datetime.datetime.now(datetime.timezone.utc))
    
    uma = relationship("Uma", back_populates="profiles")
    runs = relationship("RunResult", back_populates="profile", cascade="all, delete-orphan")

class RunResult(Base):
    __tablename__ = "run_results"
    id = Column(Integer, primary_key=True, index=True)
    profile_id = Column(Integer, ForeignKey("profiles.id"), nullable=False)
    score = Column(Integer, nullable=False)
    run_date = Column(DateTime, default=lambda: datetime.datetime.now(datetime.timezone.utc))
    
    profile = relationship("Profile", back_populates="runs")